import { z } from "zod"
import { FouladError } from "../errors"
import { AI_EXECUTION_MODULE } from "../../../modules/ai-execution"
import { TENANT_MODULE } from "../../../modules/tenant"
import { isTestBusiness } from "../test-business"
import { isFlaggedTestBusiness } from "../production-metrics"
import { withDefaults, DEFAULT_PLATFORM_CEILING_USD_E4, DEFAULT_TENANT_CEILING_USD_E4, DEFAULT_RUN_CEILING_USD_E4, DEFAULT_APPROVAL_THRESHOLD_USD_E4, MAX_ALLOWED_TENANTS, buildGateOpen, type BuildGate, MAX_SHARE_OF_CREDITS, approvalThreshold, tenantCeiling, WARNING_LEVELS, effectiveCap, envEnabled, isOwnerActor, officeActivated, periodOf, runningBuildSha, sameSha, warningLevel, type OfficeActivation } from "./control"

/**
 * Platform control of native AI execution (docs/native-ai-execution.md §5): the Sedra owner's kill switch,
 * allow-list of businesses (handles validated here), verified monthly credits, reserve, ceilings, model prices and resuming
 * after a suspension. Served by platform-admin routes (/sedra/app/admin/native-ai/*), never by merchant or AI
 * credentials, and audited.
 */
const E4 = z.number().int().min(0).max(2_000_000_000)
const Price = z.object({ input: z.number().min(0).max(1000), output: z.number().min(0).max(1000), cache_read: z.number().min(0).max(1000), cache_write: z.number().min(0).max(1000) }).strict()

export async function currentControl(c: any) {
  const s = c.resolve(AI_EXECUTION_MODULE)
  const [row] = await s.listAiExecutionControls({ key: "global" }, { take: 1 })
  if (!row) return null
  // The platform build gate lives in its own row; the view needs it to say whether a business is active now.
  const [g] = await s.listAiExecutionControls({ key: "office_build_gate" }, { take: 1 })
  return { ...row, office_build_gate: g?.key === "office_build_gate" ? g.office_activations?.gate ?? null : null }
}

export function controlView(row: any) {
  const ctl = withDefaults(row)
  return {
    environment_enabled: envEnabled(), enabled: ctl.enabled, allowed_tenants: ctl.allowed_tenants ?? [], max_allowed_tenants: MAX_ALLOWED_TENANTS,
    /** Ceilings shipped in code, used until an admin sets others (POST admin/native-ai/control). Credits stay unverified until the owner sets them. */
    defaults: { platform_ceiling_usd_e4: DEFAULT_PLATFORM_CEILING_USD_E4, tenant_ceiling_usd_e4: DEFAULT_TENANT_CEILING_USD_E4, run_ceiling_usd_e4: DEFAULT_RUN_CEILING_USD_E4, approval_threshold_usd_e4: DEFAULT_APPROVAL_THRESHOLD_USD_E4, period_credit_usd_e4: null },
    /** What each allowed business may spend in a period: its explicit ceiling, else the default. */
    allowed_tenant_ceilings: Object.fromEntries((ctl.allowed_tenants ?? []).map((t: string) => [t, tenantCeiling(ctl, t)])), period_credit_usd_e4: ctl.period_credit_usd_e4,
    safety_margin_usd_e4: ctl.safety_margin_usd_e4, platform_ceiling_usd_e4: ctl.platform_ceiling_usd_e4, effective_cap_usd_e4: effectiveCap(ctl),
    tenant_ceiling_usd_e4: ctl.tenant_ceiling_usd_e4, tenant_ceilings: ctl.tenant_ceilings ?? {}, run_ceiling_usd_e4: ctl.run_ceiling_usd_e4, approval_threshold_usd_e4: approvalThreshold(ctl),
    model_prices: ctl.model_prices ?? {}, warning_levels: WARNING_LEVELS,
    office_activations: Object.fromEntries(Object.entries(ctl.office_activations ?? {}).map(([t, a]) => [t, { ...(a as any), active: officeActivated(ctl, t) }])), office_build_gate: ctl.office_build_gate ?? null, office_gate_open: buildGateOpen(ctl), warned_level: ctl.warned_level ?? null, warned_period: ctl.warned_period ?? null,
    suspended_at: ctl.suspended_at ?? null, suspended_reason: ctl.suspended_reason ?? null, version: row?.version ?? 0, updated_by: row?.updated_by ?? null,
  }
}

export const ControlChange = z.object({
  if_version: z.number().int().min(0), enabled: z.boolean().optional(),
  /** One allowed business by handle (replaces the list); null clears the allow-list. Kept for older callers. */
  allowed_tenant_handle: z.string().trim().min(3).max(64).nullable().optional(),
  /** Owner decision 2026-12-03: the explicit allow-list of businesses, by handle (replaces the list; [] clears it). */
  allowed_tenant_handles: z.array(z.string().trim().min(3).max(64)).max(MAX_ALLOWED_TENANTS).optional(),
  approval_threshold_usd_e4: E4.optional(),
  period_credit_usd_e4: E4.nullable().optional(), safety_margin_usd_e4: E4.nullable().optional(), platform_ceiling_usd_e4: E4.nullable().optional(),
  tenant_ceiling_usd_e4: E4.optional(), tenant_ceilings: z.record(z.string().min(3).max(64), E4).optional(), run_ceiling_usd_e4: E4.optional(),
  model_prices: z.record(z.string().min(3).max(64), Price).optional(), resume: z.literal(true).optional(), reason: z.string().trim().max(300).optional(),
  /**
   * Living Office activation steps for one business (the Core checks are recorded by runOfficeIntegrationChecks):
   * record Sedra-Apple's Build 11 confirmation, then the owner's approval (the calling platform admin), or deactivate.
   */
  activation: z.object({ tenant_id: z.string().min(3).max(64), apple_confirmed_build: z.string().trim().min(1).max(40).optional(), owner_approve: z.literal(true).optional(), deactivate: z.literal(true).optional() }).strict().optional(),
}).strict()

export async function setControl(c: any, actorId: string, i: z.infer<typeof ControlChange>) {
  const s = c.resolve(AI_EXECUTION_MODULE)
  const row = await currentControl(c)
  if ((row?.version ?? 0) !== i.if_version) throw new FouladError("conflict", "The control changed since you read it", { reason: "version_mismatch", current_version: row?.version ?? 0 })
  let allowed: string[] | undefined
  if (i.allowed_tenant_handle !== undefined && i.allowed_tenant_handles !== undefined) throw new FouladError("invalid_input", "Send either allowed_tenant_handle or allowed_tenant_handles", { reason: "ambiguous_allow_list" })
  const handles = i.allowed_tenant_handles ?? (i.allowed_tenant_handle === undefined ? undefined : i.allowed_tenant_handle === null ? [] : [i.allowed_tenant_handle])
  if (handles) {
    allowed = []
    for (const handle of [...new Set(handles)]) {
      const [t] = await c.resolve(TENANT_MODULE).listTenants({ handle }, { take: 1 })
      if (!t) throw new FouladError("not_found", "No business with that handle", { reason: "unknown_handle", handle })
      if (t.status !== "active") throw new FouladError("invalid_input", "Only an active business can be allowed", { reason: "tenant_not_active", handle })
      allowed.push(t.id)
    }
  }
  const { if_version: _v, resume, reason: _r, activation, allowed_tenant_handle: _h, allowed_tenant_handles: _hs, ...fields } = i
  const data: any = { ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)), ...(allowed ? { allowed_tenants: allowed } : {}), ...(resume ? { suspended_at: null, suspended_reason: null } : {}), updated_by: actorId, version: (row?.version ?? 0) + 1 }
  if (activation) {
    const all: Record<string, OfficeActivation> = { ...(row?.office_activations ?? {}) }
    const cur: OfficeActivation = { ...(all[activation.tenant_id] ?? {}) }
    if (activation.deactivate) delete all[activation.tenant_id]
    else {
      // Separate, ordered steps: Core checks (activation-check) -> Sedra-Apple confirmation -> owner approval.
      if (activation.apple_confirmed_build && activation.owner_approve) throw new FouladError("invalid_input", "Record Sedra-Apple's confirmation and the owner's approval in separate calls", { reason: "separate_steps_required" })
      if (!cur.core_checks?.passed_at) throw new FouladError("conflict", "Run the Core integration checks on this business first", { reason: "core_checks_missing" })
      if (activation.apple_confirmed_build) Object.assign(cur, { apple_build: activation.apple_confirmed_build, apple_confirmed_at: new Date().toISOString(), apple_confirmed_by: actorId, owner_approved_by: null, owner_approved_at: null })
      if (activation.owner_approve) {
        if (!cur.apple_confirmed_at) throw new FouladError("conflict", "Sedra-Apple has not confirmed its checks against this business", { reason: "apple_confirmation_missing" })
        if (!isOwnerActor(actorId)) throw new FouladError("forbidden", "Only the owner can give the owner approval", { reason: "owner_only" })
        Object.assign(cur, { owner_approved_by: actorId, owner_approved_at: new Date().toISOString() })
      }
      all[activation.tenant_id] = cur
    }
    data.office_activations = all
  }
  const saved = row ? await s.updateAiExecutionControls({ id: row.id, ...data }) : await s.createAiExecutionControls({ key: "global", ...data })
  return controlView({ ...saved, office_build_gate: row?.office_build_gate ?? null })
}

/** Ledger totals for a period: overall, and by business, specialist, assignment and model (actual cost). */
/**
 * Platform AI usage for a period. The budget fields (committed_usd_e4, warning_level, cap) always count every
 * non-simulated run, because QA runs spend real credits. The breakdowns (`by`) are production only by default: runs on
 * test businesses (authoritative flag settings.test_business) are summed under `qa` and listed in `by` only with
 * includeTest.
 */
export async function platformUsage(c: any, period = periodOf(new Date()), o: { includeTest?: boolean } = {}) {
  const runs = await c.resolve(AI_EXECUTION_MODULE).listAiRuns({ period }, { take: 100000 })
  const tenantIds = [...new Set(runs.map((r: any) => r.tenant_id).filter(Boolean))] as string[]
  const tenants = tenantIds.length ? await c.resolve(TENANT_MODULE).listTenants({ id: tenantIds }, { take: tenantIds.length, select: ["id", "settings"] }) : []
  const testTenant = new Set(tenants.filter((t: any) => isFlaggedTestBusiness(t)).map((t: any) => t.id))
  const qa = { runs: 0, used_usd_e4: 0, reserved_usd_e4: 0, businesses: 0 }
  qa.businesses = testTenant.size
  const add = (m: Record<string, any>, k: string, r: any) => {
    const b = (m[k] ??= { used_usd_e4: 0, reserved_usd_e4: 0, runs: 0, refused: 0, failed: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 })
    b.runs++
    if (["reserved", "running"].includes(r.status)) b.reserved_usd_e4 += r.reserved_usd_e4
    else b.used_usd_e4 += r.actual_usd_e4 ?? r.reserved_usd_e4
    if (r.status === "refused") b.refused++
    if (r.status === "failed" || r.status === "abandoned") b.failed++
    for (const t of ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]) b[t] += r[t] ?? 0
  }
  const by = { business: {} as Record<string, any>, specialist: {} as Record<string, any>, assignment: {} as Record<string, any>, model: {} as Record<string, any> }
  const simulated = { runs: 0, usd_e4: 0 }
  let committedAll = 0 // QA runs not listed in `by` (they still spend real credits)
  for (const r of runs) {
    // Fake-provider activity is never real spend: counted apart, never in the totals below.
    if (r.simulated) { simulated.runs++; simulated.usd_e4 += r.actual_usd_e4 ?? r.reserved_usd_e4; continue }
    const isQa = testTenant.has(r.tenant_id)
    if (isQa) {
      qa.runs++
      if (["reserved", "running"].includes(r.status)) qa.reserved_usd_e4 += r.reserved_usd_e4
      else qa.used_usd_e4 += r.actual_usd_e4 ?? r.reserved_usd_e4
      committedAll += ["reserved", "running"].includes(r.status) ? r.reserved_usd_e4 : r.actual_usd_e4 ?? r.reserved_usd_e4
      if (!o.includeTest) continue
    }
    add(by.business, r.tenant_id, r)
    add(by.specialist, r.specialist ?? "none", r)
    if (r.assignment_id) add(by.assignment, r.assignment_id, r)
    add(by.model, r.model, r)
  }
  const row = await currentControl(c)
  const ctl = withDefaults(row)
  const listed = Object.values(by.business).reduce((s: number, b: any) => s + b.used_usd_e4 + b.reserved_usd_e4, 0)
  // Budget: every real (non-simulated) run, production and QA. When QA runs are listed in `by` they are already in it.
  const committed = listed + (o.includeTest ? 0 : committedAll)
  const productionCommitted = listed - (o.includeTest ? qa.used_usd_e4 + qa.reserved_usd_e4 : 0)
  return {
    period, committed_usd_e4: committed, credits_usd_e4: ctl.period_credit_usd_e4, ceiling_share: MAX_SHARE_OF_CREDITS, effective_cap_usd_e4: effectiveCap(ctl),
    reserve_usd_e4: ctl.period_credit_usd_e4 != null ? ctl.period_credit_usd_e4 - (effectiveCap(ctl) ?? 0) : null,
    warning_level: warningLevel(ctl, committed), suspended_at: ctl.suspended_at ?? null, by, simulated,
    test_data_included: o.includeTest === true, production_committed_usd_e4: productionCommitted,
    qa: { ...qa, description: "Runs on test businesses (QA). Real spend: included in committed_usd_e4; listed in `by` only with include_test=1." },
  }
}

type CheckResult = { name: string; ok: boolean; detail?: unknown }
const checker = (results: CheckResult[]) => async (name: string, fn: () => Promise<unknown>) => {
  try { const detail = await fn(); results.push({ name, ok: true, ...(detail !== undefined ? { detail } : {}) }) } catch (e: any) { results.push({ name, ok: false, detail: String(e?.message ?? e).slice(0, 200) }) }
}

/** The Core checks that need no business: schema, database-time triggers, capabilities registered. */
async function platformChecks(c: any, check: ReturnType<typeof checker>) {
  const pg = c.resolve("__pg_connection__")
  await check("schema", async () => {
    const { rows } = await pg.raw(`select table_name, column_name from information_schema.columns where (table_name = 'foulad_business_assignment' and column_name in ('lifecycle','execution_mode','specialist','last_report_at','expected_duration_s','lease_expires_at','condition','retry_count')) or (table_name = 'foulad_ai_run' and column_name = 'simulated') or (table_name = 'foulad_ai_execution_control' and column_name = 'office_activations')`)
    if (rows.length < 10) throw new Error(`missing columns (${rows.length}/10)`)
  })
  await check("db_time_trigger", async () => {
    const { rows } = await pg.raw(`select count(*)::int as n from pg_trigger where tgname like '%_stamp_db_time'`)
    if (Number(rows[0]?.n) < 10) throw new Error(`triggers: ${rows[0]?.n}`)
  })
  await check("capabilities", async () => {
    const { getCapability } = require("../capabilities")
    const missing = ["office.feed", "office.assignment.report", "office.assignments.create", "office.assignments.cancel", "office.assignments.retry", "office.ai_usage", "office.personalisation.get", "office.personalisation.set"].filter((n) => !getCapability(n))
    if (missing.length) throw new Error(`missing ${missing.join(", ")}`)
  })
}

const GATE_KEY = "office_build_gate"
const gateAttempts = new Map<string, number>()
/** A failed or missing gate is re-checked lazily at most this often per build (the job re-checks every tick). */
export const GATE_RETRY_MS = 60_000

/**
 * Platform release gate (owner decision 2026-12-03): runs the business-independent Core integration checks for the
 * running build and records the result with its SHA, in its own control row. Automatic: the Living Office job runs it
 * every tick and the first request after a deploy runs it lazily; there is no human step. It records a failure too, so
 * the state is visible, and it fails closed: a build whose checks failed, or whose SHA is unknown, serves nobody.
 */
export async function runBuildGate(c: any, o: { env?: Record<string, string | undefined>; now?: Date } = {}): Promise<BuildGate | null> {
  const running = runningBuildSha(o.env ?? process.env)
  if (!running) return null
  const results: CheckResult[] = []
  const check = checker(results)
  try { await platformChecks(c, check) } catch (e: any) { results.push({ name: "gate_error", ok: false, detail: String(e?.message ?? e).slice(0, 200) }) }
  const gate: BuildGate = { sha: running, passed: results.length > 0 && results.every((r) => r.ok), checked_at: (o.now ?? new Date()).toISOString(), results }
  const s = c.resolve(AI_EXECUTION_MODULE)
  const [row] = await s.listAiExecutionControls({ key: GATE_KEY }, { take: 1 })
  if (row) await s.updateAiExecutionControls({ id: row.id, office_activations: { gate }, updated_by: "system", version: (row.version ?? 0) + 1 })
  else await s.createAiExecutionControls({ key: GATE_KEY, office_activations: { gate }, updated_by: "system", version: 1 })
  return gate
}

/**
 * Makes sure the gate for the running build has been evaluated: a no-op when it already passes; otherwise (no record
 * for this build, or a failed one) runs it, throttled per build. Returns the current gate; never throws.
 */
export async function ensureBuildGate(c: any, current: BuildGate | null | undefined, o: { env?: Record<string, string | undefined>; force?: boolean } = {}): Promise<BuildGate | null | undefined> {
  const env = o.env ?? process.env
  const running = runningBuildSha(env)
  if (!running) return current
  if (!o.force && current?.passed && sameSha(current.sha, running)) return current
  const last = gateAttempts.get(running) ?? 0
  if (!o.force && Date.now() - last < GATE_RETRY_MS) return current
  gateAttempts.set(running, Date.now())
  try { return (await runBuildGate(c, { env })) ?? current } catch { return current }
}

/**
 * Core-side integration checks for activating the Living Office on one business (any active business; deterministic;
 * no AI, no credits, no writes to the business's data): the business-independent checks plus the business's own.
 * Passing records them on the business's persistent activation (a re-run keeps the later steps; the record is not
 * tied to a build, the platform gate covers each build).
 */
export async function runOfficeIntegrationChecks(c: any, actorId: string, tenantId: string, deployedSha: string) {
  const results: CheckResult[] = []
  // The SHA must be the running build's: the checks prove THIS deployment, never a caller-supplied claim.
  const running = runningBuildSha()
  results.push(sameSha(deployedSha, running) ? { name: "deployed_sha", ok: true, detail: running } : { name: "deployed_sha", ok: false, detail: running ? "does not match the running build" : "running build SHA unknown" })
  const check = checker(results)
  const pg = c.resolve("__pg_connection__")
  await check("business_active", async () => {
    const t = await c.resolve(TENANT_MODULE).retrieveTenant(tenantId)
    if (t?.status !== "active") throw new Error("the business is not active")
    return { test_business: isTestBusiness(t) }
  })
  await platformChecks(c, check)
  await check("feed_reads", async () => {
    const s = c.resolve("foulad_business_memory")
    const [a, e] = await Promise.all([s.listBusinessAssignments({ tenant_id: tenantId }, { take: 1 }), s.listBusinessActivities({ tenant_id: tenantId }, { take: 1 })])
    return { assignments: a.length, events: e.length }
  })
  await check("ledger", async () => { await pg.raw(`select count(*) from "foulad_ai_run" where tenant_id = ?`, [tenantId]) })
  const passed = results.every((r) => r.ok)
  if (passed) {
    const row = await currentControl(c)
    const all: Record<string, OfficeActivation> = { ...(row?.office_activations ?? {}) }
    all[tenantId] = { ...(all[tenantId] ?? {}), deployed_sha: running!, core_checks: { passed_at: new Date().toISOString(), results } }
    const s = c.resolve(AI_EXECUTION_MODULE)
    if (row) await s.updateAiExecutionControls({ id: row.id, office_activations: all, updated_by: actorId, version: (row.version ?? 0) + 1 })
    else await s.createAiExecutionControls({ key: "global", office_activations: all, updated_by: actorId, version: 1 })
  }
  return { tenant_id: tenantId, deployed_sha: deployedSha, passed, results }
}
