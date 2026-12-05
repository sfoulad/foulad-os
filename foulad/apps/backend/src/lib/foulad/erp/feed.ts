import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils"
import { ERP_MODULE } from "../../../modules/erp"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { erpGatewayConfig, feedEvents, type ErpGatewayConfig, type FeedPage } from "./client"
import { erpEligible, erpSyncEnabled } from "./outbox"

/**
 * ERP to Core synchronization (contract erp-core-v1, "ERP-to-Core event feed"; ADR 0021 addendum).
 *
 * Protected by construction:
 * - Pull only. Core calls the private, signed gateway; the ERP never calls Core and Core exposes no endpoint for it.
 * - Behind SEDRA_ERP_SYNC, for test businesses whose ledger is `ready` only (the same gate as the outbox).
 * - Business-bound. Every event must carry the business id Core signed the request with; one foreign or malformed event
 *   refuses the whole page, nothing of it is stored and the cursor stays where it was (fail closed, audited).
 * - Exactly once. Rows are keyed by (business, ERP `event_id`), never by the id alone: each ERP site names its own
 *   documents, so two businesses can send the same id; a replayed page adds nothing. An event whose entity version is
 *   not newer than one Core holds is kept as `ignored_stale` and never applied.
 * - Durable checkpoint. The page's rows and the new cursor are written in one transaction, so a crash replays the page.
 * - Ownership. Only ERP-owned accounting documents arrive here (invoices and credit notes raised in ERPNext,
 *   depreciation). Core never takes stock, prices, catalogue, customers or orders from the ERP.
 */
export const ERP_FEED_TYPES = ["invoice.issued", "credit_note.issued", "depreciation.posted"] as const
export const ERP_FEED_CAPABILITY = "accounting.erp_feed"
export const ERP_FEED_MAX_DATA_BYTES = 64 * 1024
export const ERP_FEED_MAX_PAGES = 10

const svc = (c: any) => c.resolve(ERP_MODULE)
const pg = (c: any) => c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
const str = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max

/** The contract check for one feed event, against the business Core asked for. Returns the failing field, or null. */
export function feedEventViolation(e: any, erpBusinessId: string): string | null {
  if (!e || typeof e !== "object" || Array.isArray(e)) return "event"
  if (!str(e.event_id, 200) || !e.event_id.startsWith("erp:")) return "event_id"
  if (e.origin !== "erp") return "origin"
  if (e.business_id !== erpBusinessId) return "business_id"
  if (!(ERP_FEED_TYPES as readonly string[]).includes(e.type)) return "type"
  if (!str(e.entity_type, 140)) return "entity_type"
  if (!str(e.entity_id, 140)) return "entity_id"
  if (!Number.isInteger(e.entity_version) || e.entity_version < 1) return "entity_version"
  if (typeof e.timestamp !== "string" || Number.isNaN(Date.parse(e.timestamp))) return "timestamp"
  for (const k of ["correlation_id", "causation_id", "actor_id"]) if (e[k] != null && !str(e[k], 200)) return k
  if (!e.data || typeof e.data !== "object" || Array.isArray(e.data)) return "data"
  if (Buffer.byteLength(JSON.stringify(e.data), "utf8") > ERP_FEED_MAX_DATA_BYTES) return "data_size"
  return null
}

async function auditFeed(c: any, tenantId: string, status: "failed" | "succeeded", input: Record<string, unknown>, result: Record<string, unknown> | null, error: string | null) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({
      actor_type: "system", actor_id: "system", tenant_id: tenantId, capability: ERP_FEED_CAPABILITY, action_class: "read", status, channel: "system",
      input_redacted: input, result_summary: result, error, duration_ms: 0,
    })
  } catch {
    try { c.resolve?.("logger")?.warn?.(`[erp] could not audit feed pull for ${tenantId}`) } catch { /* logging never fails a pull */ }
  }
}

export type ApplySummary = { applied: number; ignored_stale: number; duplicate: number }

/**
 * Applies one validated page and stores its cursor in a single transaction. Returns the counts. Never logs `data`.
 */
export async function applyFeedPage(c: any, biz: { id: string; tenant_id: string; erp_business_id: string }, events: any[], next: string | null, now = new Date()): Promise<ApplySummary> {
  const out: ApplySummary = { applied: 0, ignored_stale: 0, duplicate: 0 }
  await pg(c).transaction(async (trx: any) => {
    for (const e of events) {
      const { rows: seen } = await trx.raw(`select 1 from foulad_erp_inbound where tenant_id = ? and event_id = ? and deleted_at is null limit 1`, [biz.tenant_id, e.event_id])
      if (seen.length) { out.duplicate += 1; continue }
      const { rows: held } = await trx.raw(
        `select max(entity_version)::int as v from foulad_erp_inbound
          where tenant_id = ? and entity_type = ? and entity_id = ? and status = 'applied' and deleted_at is null`,
        [biz.tenant_id, e.entity_type, e.entity_id])
      const stale = held[0]?.v != null && e.entity_version <= held[0].v
      const r = await trx.raw(
        `insert into foulad_erp_inbound (id, event_id, tenant_id, erp_business_id, type, entity_type, entity_id, entity_version,
                correlation_id, causation_id, erp_actor_id, erp_timestamp, data, status, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?) on conflict (tenant_id, event_id) where deleted_at is null do nothing`,
        [generateEntityId(undefined, "erpi"), e.event_id, biz.tenant_id, biz.erp_business_id, e.type, e.entity_type, e.entity_id, e.entity_version,
          e.correlation_id ?? null, e.causation_id ?? null, e.actor_id ?? null, new Date(e.timestamp), JSON.stringify(e.data), stale ? "ignored_stale" : "applied", now, now])
      if (!Number(r?.rowCount ?? 1)) { out.duplicate += 1; continue }
      if (stale) out.ignored_stale += 1
      else out.applied += 1
    }
    // The cursor moves only with its page. A null `next` keeps the stored cursor: a later replay is deduplicated.
    await trx.raw(
      `update foulad_erp_business set feed_cursor = coalesce(?, feed_cursor), feed_pulled_at = ?, feed_error_reason = null, updated_at = ? where id = ?`,
      [next, now, now, biz.id])
  })
  return out
}

export type FeedSummary = ApplySummary & { pages: number; skipped?: string; refused?: string }

/** Pulls and applies the ERP feed of one business, up to `maxPages` pages. */
export async function pullErpFeed(c: any, tenantId: string, opts: { env?: NodeJS.ProcessEnv; now?: Date; config?: ErpGatewayConfig | null; fetchPage?: (cfg: ErpGatewayConfig, business: string, after: string | null) => Promise<FeedPage>; maxPages?: number } = {}): Promise<FeedSummary> {
  const env = opts.env ?? process.env
  const out: FeedSummary = { pages: 0, applied: 0, ignored_stale: 0, duplicate: 0 }
  if (!erpSyncEnabled(env)) return { ...out, skipped: "disabled" }
  const cfg = opts.config === undefined ? erpGatewayConfig(env) : opts.config
  if (!cfg) return { ...out, skipped: "not_configured" }
  const gate = await erpEligible(c, tenantId, env)
  if (!gate.ok) return { ...out, skipped: gate.reason }
  const [biz] = await svc(c).listErpBusinesses({ tenant_id: tenantId }, { take: 1 })
  if (!biz || biz.state !== "ready") return { ...out, skipped: "not_ready" }
  const fetchPage = opts.fetchPage ?? ((cf, b, after) => feedEvents(cf, b, after))
  const fail = async (reason: string, extra: Record<string, unknown> = {}) => {
    await svc(c).updateErpBusinesses({ id: biz.id, feed_error_reason: reason.slice(0, 120), feed_pulled_at: opts.now ?? new Date() })
    await auditFeed(c, tenantId, "failed", { erp_business_id: biz.erp_business_id, ...extra }, { pages: out.pages, applied: out.applied }, reason)
    return { ...out, refused: reason }
  }
  let cursor: string | null = biz.feed_cursor ?? null
  for (let i = 0; i < (opts.maxPages ?? ERP_FEED_MAX_PAGES); i++) {
    const page = await fetchPage(cfg, biz.erp_business_id, cursor)
    if (page.kind !== "ok") return fail(`feed_${page.reason}`)
    for (const e of page.events) {
      const bad = feedEventViolation(e, biz.erp_business_id)
      // One bad event refuses the page: nothing is stored and the cursor stays (fail closed). Ids only, never data.
      if (bad) return fail(`feed_contract:${bad}`, { event_id: typeof e?.event_id === "string" ? e.event_id.slice(0, 200) : null })
    }
    if (page.next !== null && !str(page.next, 512)) return fail("feed_contract:next")
    const s = await applyFeedPage(c, biz, page.events, page.next, opts.now)
    out.pages += 1
    out.applied += s.applied
    out.ignored_stale += s.ignored_stale
    out.duplicate += s.duplicate
    if (page.next) cursor = page.next
    if (!page.has_more || !page.next) break
  }
  if (out.applied || out.ignored_stale) await auditFeed(c, tenantId, "succeeded", { erp_business_id: biz.erp_business_id }, { ...out }, null)
  return out
}

/** Every ready business; one failing business never stops the others. Called by the erp-sweep job. */
export async function pullErpFeeds(c: any, opts: Parameters<typeof pullErpFeed>[2] = {}) {
  if (!erpSyncEnabled(opts.env ?? process.env)) return { businesses: 0, applied: 0, refused: 0, skipped: "disabled" as const }
  const businesses = await svc(c).listErpBusinesses({ state: "ready" }, { take: 500 })
  let applied = 0, refused = 0
  for (const b of businesses) {
    try {
      const r = await pullErpFeed(c, b.tenant_id, opts)
      applied += r.applied
      if (r.refused) refused += 1
    } catch {
      refused += 1
      try { c.resolve?.("logger")?.warn?.(`[erp] feed pull failed for ${b.erp_business_id}`) } catch { /* logging never fails a pull */ }
    }
  }
  return { businesses: businesses.length, applied, refused }
}

/** accounting.sync_status: the inbound half (counts and reason codes only). */
export async function erpFeedStatus(c: any, tenantId: string) {
  const [biz] = await svc(c).listErpBusinesses({ tenant_id: tenantId }, { take: 1 })
  const { rows } = await pg(c).raw(
    `select status, type, count(*)::int as n, max(erp_timestamp) as latest from foulad_erp_inbound
      where tenant_id = ? and deleted_at is null group by status, type`, [tenantId])
  const by_type: Record<string, number> = {}
  let applied = 0, ignored = 0, latest: Date | null = null
  for (const r of rows) {
    if (r.status === "applied") { applied += r.n; by_type[r.type] = (by_type[r.type] ?? 0) + r.n } else ignored += r.n
    if (r.latest && (!latest || new Date(r.latest) > latest)) latest = new Date(r.latest)
  }
  return { applied, ignored_stale: ignored, by_type, latest_event_at: latest, pulled_at: biz?.feed_pulled_at ?? null, last_error_reason: biz?.feed_error_reason ?? null }
}
