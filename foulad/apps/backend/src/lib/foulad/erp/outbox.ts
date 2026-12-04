import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ERP_MODULE } from "../../../modules/erp"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { TENANT_MODULE } from "../../../modules/tenant"
import { featureEnabled } from "../feature-flags"
import { applyEvent, erpGatewayConfig, type ErpGatewayConfig, type ErpOutcome } from "./client"
import { ensureErpBusiness, erpBusinessOf, safeReason } from "./business"

/**
 * Durable Core to ERP financial event outbox (ADR 0021).
 *
 * Gates, all required, checked at enqueue AND again at delivery:
 *  1. SEDRA_ERP_SYNC is on (off by default: nothing is written or sent);
 *  2. the business has settings.test_business === true (synthetic and QA businesses only; real merchants are not
 *     approved). A `qa-` handle alone is not enough.
 *
 * Guarantees: one row per deterministic event_id (unique index; a re-emit returns the existing row); a row is
 * `applied` only after a 2xx with the ERP document name, which is stored; ERP unavailability leaves the row
 * pending with exponential backoff; a permanent refusal moves it to the dead letter (`failed_permanent`), recorded in
 * the audit log so it appears in operations.failed; a crash after sending leaves the row `sent` with a lease and it is
 * re-sent after the lease (safe: ERP is idempotent on event_id). Rows are never deleted by this code.
 */
export type ErpEventType = "order.invoiced" | "payment.captured"
export type ErpActor = { type: "user" | "ai" | "system"; id: string | null; correlation_id: string | null }

export const ERP_LEASE_MS = 5 * 60_000
export const ERP_BACKOFF_BASE_MS = 30_000
export const ERP_BACKOFF_MAX_MS = 60 * 60_000
/** Retryable failures move to the dead letter after this many attempts (about a day at the maximum backoff). */
export const ERP_MAX_ATTEMPTS = 30
export const ERP_DELIVERY_CAPABILITY = "accounting.erp_delivery"

const svc = (c: any) => c.resolve(ERP_MODULE)
const pg = (c: any) => c.resolve(ContainerRegistrationKeys.PG_CONNECTION)

export const erpSyncEnabled = (env: NodeJS.ProcessEnv = process.env) => featureEnabled("erp_sync", env)

/** Maps Core's `created_by` ("user:usr_..", "api_client:..", "device:..", "system:..") to the outbox actor. */
export function actorFrom(createdBy: unknown, correlationId: string | null = null): ErpActor {
  const s = typeof createdBy === "string" ? createdBy : ""
  const [kind, ...rest] = s.split(":")
  const id = rest.join(":") || null
  if (kind === "user" && id) return { type: "user", id, correlation_id: correlationId }
  if (kind === "api_client" && id) return { type: "ai", id, correlation_id: correlationId }
  if (/^user_/.test(s)) return { type: "user", id: s, correlation_id: correlationId }
  return { type: "system", id: kind === "system" || kind === "device" ? id : null, correlation_id: correlationId }
}

const settingsOf = (t: any) => {
  const s = t?.settings
  if (typeof s !== "string") return s ?? null
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

/** The owner's gate: flag on and an explicitly flagged test business. */
export async function erpEligible(c: any, tenantId: string, env: NodeJS.ProcessEnv = process.env): Promise<{ ok: true; tenant: any } | { ok: false; reason: "disabled" | "unknown_tenant" | "not_test_business" }> {
  if (!erpSyncEnabled(env)) return { ok: false, reason: "disabled" }
  const [tenant] = await c.resolve(TENANT_MODULE).listTenants({ id: tenantId }, { take: 1 })
  if (!tenant) return { ok: false, reason: "unknown_tenant" }
  if (settingsOf(tenant)?.test_business !== true) return { ok: false, reason: "not_test_business" }
  return { ok: true, tenant }
}

export type EnqueueInput = {
  tenantId: string
  type: ErpEventType
  eventId: string
  sourceId: string
  /** The adapter event, or null with `failure` when Core cannot build it (kept as a dead letter, never dropped). */
  event: Record<string, unknown> | null
  failure?: string
  actor: ErpActor
}

export type EnqueueResult = { status: "skipped"; reason: string } | { status: "created" | "exists"; row: any }

/** Writes the outbox row for one financial fact. Idempotent on eventId. */
export async function enqueueErpEvent(c: any, input: EnqueueInput, env: NodeJS.ProcessEnv = process.env): Promise<EnqueueResult> {
  const gate = await erpEligible(c, input.tenantId, env)
  if (!gate.ok) return { status: "skipped", reason: gate.reason }
  const existing = await findByEventId(c, input.eventId)
  if (existing) return { status: "exists", row: existing }
  const biz = await ensureErpBusiness(c, input.tenantId)
  const failed = !input.event
  const payload = input.event ?? { source_id: input.sourceId }
  if (input.event && (input.event.event_id !== input.eventId || input.event.type !== input.type)) throw new Error("ERP event id or type does not match the outbox row")
  let row: any
  try {
    row = await svc(c).createErpOutboxEvents({
      event_id: input.eventId, tenant_id: input.tenantId, erp_business_id: biz.erp_business_id, type: input.type, source_id: input.sourceId, payload,
      actor_type: input.actor.type, actor_id: input.actor.id, correlation_id: input.actor.correlation_id,
      status: failed ? "failed_permanent" : "pending", attempts: 0, next_attempt_at: new Date(),
      last_error_reason: failed ? safeReason(input.failure ?? "unbuildable") : null,
    })
  } catch (e) {
    const again = await findByEventId(c, input.eventId)
    if (again) return { status: "exists", row: again }
    throw e
  }
  if (failed) await auditDeadLetter(c, row)
  return { status: "created", row }
}

export async function findByEventId(c: any, eventId: string) {
  const [row] = await svc(c).listErpOutboxEvents({ event_id: eventId }, { take: 1 })
  return row ?? null
}

/** Exponential backoff: 30 s, 1 min, 2 min ... capped at 1 h, plus up to 20 % jitter. */
export function backoffMs(attempts: number, rand: () => number = Math.random): number {
  const base = Math.min(ERP_BACKOFF_MAX_MS, ERP_BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1))
  return Math.round(base * (1 + 0.2 * Math.min(1, Math.max(0, rand()))))
}

/**
 * Claims due rows atomically (FOR UPDATE SKIP LOCKED): pending or lease-expired sent rows, not of a suspended or
 * failed business, and a payment only after its order's invoice is applied (the adapter settles an existing invoice).
 */
async function claimDue(c: any, now: Date, limit: number): Promise<string[]> {
  const lease = new Date(now.getTime() + ERP_LEASE_MS)
  const { rows } = await pg(c).raw(
    `update foulad_erp_outbox set status = 'sent', attempts = attempts + 1, next_attempt_at = ?, updated_at = now()
      where id in (
        select o.id from foulad_erp_outbox o
         where o.deleted_at is null and o.status in ('pending', 'sent') and o.next_attempt_at <= ?
           and not exists (select 1 from foulad_erp_business b where b.tenant_id = o.tenant_id and b.deleted_at is null and b.state in ('suspended', 'failed'))
           and (o.type <> 'payment.captured' or exists (
                 select 1 from foulad_erp_outbox i where i.deleted_at is null and i.status = 'applied'
                    and i.tenant_id = o.tenant_id and i.event_id = 'ord_' || (o.payload->>'order_id') || ':invoiced'))
         order by o.next_attempt_at asc, o.created_at asc
         limit ?
         for update of o skip locked)
      returning id`,
    [lease, now, limit])
  return rows.map((r: any) => r.id)
}

export type Sender = (cfg: ErpGatewayConfig, business: string, company: string | null, ev: Record<string, unknown>) => Promise<ErpOutcome>
export type DeliverOptions = { env?: NodeJS.ProcessEnv; now?: Date; limit?: number; send?: Sender; config?: ErpGatewayConfig | null; rand?: () => number }
export type DeliverSummary = { skipped?: string; claimed: number; applied: number; retrying: number; waiting_provisioning: number; dead_lettered: number }

/** One delivery pass (the erp-outbox job). Never throws for a single row's failure. */
export async function deliverDue(c: any, opts: DeliverOptions = {}): Promise<DeliverSummary> {
  const env = opts.env ?? process.env
  const out: DeliverSummary = { claimed: 0, applied: 0, retrying: 0, waiting_provisioning: 0, dead_lettered: 0 }
  if (!erpSyncEnabled(env)) return { ...out, skipped: "disabled" }
  const cfg = opts.config === undefined ? erpGatewayConfig(env) : opts.config
  if (!cfg) return { ...out, skipped: "not_configured" }
  const now = opts.now ?? new Date()
  const ids = await claimDue(c, now, opts.limit ?? 25)
  out.claimed = ids.length
  if (!ids.length) return out
  const rows = await svc(c).listErpOutboxEvents({ id: ids }, { take: ids.length, order: { created_at: "ASC" } })
  const send: Sender = opts.send ?? ((cf, b, co, ev) => applyEvent(cf, b, co, ev))
  for (const row of rows) {
    const r = await deliverOne(c, row, cfg, send, now, env, opts.rand)
    out[r] += 1
  }
  return out
}

type RowResult = "applied" | "retrying" | "waiting_provisioning" | "dead_lettered"

async function deliverOne(c: any, row: any, cfg: ErpGatewayConfig, send: Sender, now: Date, env: NodeJS.ProcessEnv, rand?: () => number): Promise<RowResult> {
  // Isolation: the business id sent is the stored id of THIS row's tenant, and must equal the id bound at enqueue.
  const biz = await erpBusinessOf(c, row.tenant_id)
  if (!biz || biz.erp_business_id !== row.erp_business_id) return deadLetter(c, row, "business_mismatch", null)
  const gate = await erpEligible(c, row.tenant_id, env)
  if (!gate.ok) {
    // The flag was switched off mid-run: put the row back untouched. A business that is no longer a test business is
    // never sent: dead letter, visible to platform admins.
    if (gate.reason === "disabled") return reschedule(c, row, now, 0, "erp_sync_disabled", null, "retrying", true)
    return deadLetter(c, row, gate.reason, null)
  }
  const ev = row.payload ?? {}
  if (ev.event_id !== row.event_id || ev.type !== row.type) return deadLetter(c, row, "payload_mismatch", null)
  let outcome: ErpOutcome
  try {
    outcome = await send(cfg, biz.erp_business_id, biz.erp_company ?? null, ev)
  } catch {
    outcome = { kind: "retryable", reason: "client_error", status: null }
  }
  if (outcome.kind === "applied") {
    await svc(c).updateErpOutboxEvents({ id: row.id, status: "applied", erp_document: outcome.document, applied_at: new Date(), last_error_reason: null, last_http_status: outcome.status })
    if (biz.state === "requested" || biz.state === "provisioning") await svc(c).updateErpBusinesses({ id: biz.id, state: "ready", state_changed_at: new Date() })
    return "applied"
  }
  if (outcome.kind === "not_provisioned") return reschedule(c, row, now, row.attempts, outcome.reason, outcome.status, "waiting_provisioning")
  if (outcome.kind === "permanent") return deadLetter(c, row, outcome.reason, outcome.status)
  if (row.attempts >= ERP_MAX_ATTEMPTS) return deadLetter(c, row, `retries_exhausted:${outcome.reason}`, outcome.status)
  return reschedule(c, row, now, row.attempts, outcome.reason, outcome.status, "retrying", false, rand)
}

async function reschedule(c: any, row: any, now: Date, attempts: number, reason: string, status: number | null, result: RowResult, giveBackAttempt = false, rand?: () => number): Promise<RowResult> {
  await svc(c).updateErpOutboxEvents({
    id: row.id, status: "pending", next_attempt_at: new Date(now.getTime() + (giveBackAttempt ? ERP_BACKOFF_BASE_MS : backoffMs(attempts, rand))),
    ...(giveBackAttempt ? { attempts: Math.max(0, row.attempts - 1) } : {}),
    last_error_reason: safeReason(reason), last_http_status: status,
  })
  return result
}

async function deadLetter(c: any, row: any, reason: string, status: number | null): Promise<RowResult> {
  const updated = await svc(c).updateErpOutboxEvents({ id: row.id, status: "failed_permanent", last_error_reason: safeReason(reason), last_http_status: status })
  await auditDeadLetter(c, { ...row, ...updated, last_error_reason: safeReason(reason) })
  return "dead_lettered"
}

/** The dead letter in the existing failed-operations surface (operations.failed reads failed audit rows). */
async function auditDeadLetter(c: any, row: any) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({
      actor_type: row.actor_type === "ai" ? "api_client" : row.actor_type ?? "system", actor_id: row.actor_id ?? "system", tenant_id: row.tenant_id,
      capability: ERP_DELIVERY_CAPABILITY, action_class: "write", status: "failed", channel: "system",
      input_redacted: { event_id: row.event_id, type: row.type }, result_summary: { attempts: row.attempts, outbox_id: row.id, http_status: row.last_http_status ?? null },
      error: row.last_error_reason ?? null, request_id: row.correlation_id ?? null, idempotency_key: row.event_id, duration_ms: 0,
    })
  } catch {
    c.resolve?.("logger")?.warn?.(`[erp] could not audit dead letter ${row.id}`)
  }
}

/** accounting.sync_status: provisioning state, outbox counts and the last error reason (reason codes only). */
export async function erpSyncStatus(c: any, tenantId: string, env: NodeJS.ProcessEnv = process.env) {
  const biz = await erpBusinessOf(c, tenantId)
  const { rows } = await pg(c).raw(
    `select status, count(*)::int as n, min(case when status in ('pending','sent') then created_at end) as oldest_open
       from foulad_erp_outbox where tenant_id = ? and deleted_at is null group by status`, [tenantId])
  const counts: Record<string, number> = { pending: 0, sent: 0, applied: 0, failed_permanent: 0 }
  let oldest: Date | null = null
  for (const r of rows) {
    counts[r.status] = r.n
    if (r.oldest_open && (!oldest || new Date(r.oldest_open) < oldest)) oldest = new Date(r.oldest_open)
  }
  const [last] = await svc(c).listErpOutboxEvents({ tenant_id: tenantId, last_error_reason: { $ne: null } }, { take: 1, order: { updated_at: "DESC" } })
  return {
    enabled: erpSyncEnabled(env),
    gateway_configured: !!erpGatewayConfig(env),
    provisioning: { state: biz?.state ?? "none", erp_business_id: biz?.erp_business_id ?? null, requested_at: biz?.requested_at ?? null, state_changed_at: biz?.state_changed_at ?? null, last_error_reason: biz?.last_error_reason ?? null },
    outbox: { ...counts, dead_letter: counts.failed_permanent, oldest_open_at: oldest },
    last_error: last ? { reason: last.last_error_reason, event_id: last.event_id, type: last.type, status: last.status, at: last.updated_at } : null,
  }
}

/** accounting.retry_failed: puts this business's dead letters (or the named ones) back to pending, attempts reset. */
export async function retryFailedErpEvents(c: any, tenantId: string, eventIds?: string[]) {
  const rows = await svc(c).listErpOutboxEvents({ tenant_id: tenantId, status: "failed_permanent", ...(eventIds?.length ? { event_id: eventIds } : {}) }, { take: 500 })
  if (rows.length) await svc(c).updateErpOutboxEvents(rows.map((r: any) => ({ id: r.id, status: "pending", attempts: 0, next_attempt_at: new Date() })))
  return { requeued: rows.length, event_ids: rows.map((r: any) => r.event_id) }
}

/** Preview for the approval: what retry_failed would requeue (no change). */
export async function previewRetryFailed(c: any, tenantId: string, eventIds?: string[]) {
  const rows = await svc(c).listErpOutboxEvents({ tenant_id: tenantId, status: "failed_permanent", ...(eventIds?.length ? { event_id: eventIds } : {}) }, { take: 500 })
  return { would_requeue: rows.length, events: rows.slice(0, 50).map((r: any) => ({ event_id: r.event_id, type: r.type, last_error_reason: r.last_error_reason, attempts: r.attempts })) }
}

