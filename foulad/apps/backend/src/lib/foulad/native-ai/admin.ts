import { z } from "zod"
import { FouladError } from "../errors"
import { AI_EXECUTION_MODULE } from "../../../modules/ai-execution"
import { TENANT_MODULE } from "../../../modules/tenant"
import { isTestBusiness } from "../test-business"
import { CLOSED, WARNING_LEVELS, effectiveCap, envEnabled, periodOf, warningLevel } from "./control"

/**
 * Platform control of native AI execution (docs/native-ai-execution.md §5): the Sedra owner's kill switch,
 * allow-list of internal test businesses, verified monthly credits, reserve, ceilings, model prices and resuming
 * after a suspension. Served by platform-admin routes (/sedra/app/admin/native-ai/*), never by merchant or AI
 * credentials, and audited.
 */
const E4 = z.number().int().min(0).max(2_000_000_000)
const Price = z.object({ input: z.number().min(0).max(1000), output: z.number().min(0).max(1000), cache_read: z.number().min(0).max(1000), cache_write: z.number().min(0).max(1000) }).strict()

export async function currentControl(c: any) {
  const [row] = await c.resolve(AI_EXECUTION_MODULE).listAiExecutionControls({ key: "global" }, { take: 1 })
  return row ?? null
}

export function controlView(row: any) {
  const ctl = row ? { ...CLOSED, ...row } : CLOSED
  return {
    environment_enabled: envEnabled(), enabled: ctl.enabled, allowed_tenants: ctl.allowed_tenants ?? [], period_credit_usd_e4: ctl.period_credit_usd_e4,
    safety_margin_usd_e4: ctl.safety_margin_usd_e4, platform_ceiling_usd_e4: ctl.platform_ceiling_usd_e4, effective_cap_usd_e4: effectiveCap(ctl),
    tenant_ceiling_usd_e4: ctl.tenant_ceiling_usd_e4, tenant_ceilings: ctl.tenant_ceilings ?? {}, run_ceiling_usd_e4: ctl.run_ceiling_usd_e4,
    model_prices: ctl.model_prices ?? {}, warning_levels: WARNING_LEVELS, warned_level: ctl.warned_level ?? null, warned_period: ctl.warned_period ?? null,
    suspended_at: ctl.suspended_at ?? null, suspended_reason: ctl.suspended_reason ?? null, version: row?.version ?? 0, updated_by: row?.updated_by ?? null,
  }
}

export const ControlChange = z.object({
  if_version: z.number().int().min(0), enabled: z.boolean().optional(), allowed_tenants: z.array(z.string().min(3).max(64)).max(50).optional(),
  period_credit_usd_e4: E4.nullable().optional(), safety_margin_usd_e4: E4.nullable().optional(), platform_ceiling_usd_e4: E4.nullable().optional(),
  tenant_ceiling_usd_e4: E4.optional(), tenant_ceilings: z.record(z.string().min(3).max(64), E4).optional(), run_ceiling_usd_e4: E4.optional(),
  model_prices: z.record(z.string().min(3).max(64), Price).optional(), resume: z.literal(true).optional(), reason: z.string().trim().max(300).optional(),
}).strict()

export async function setControl(c: any, actorId: string, i: z.infer<typeof ControlChange>) {
  const s = c.resolve(AI_EXECUTION_MODULE)
  const row = await currentControl(c)
  if ((row?.version ?? 0) !== i.if_version) throw new FouladError("conflict", "The control changed since you read it", { reason: "version_mismatch", current_version: row?.version ?? 0 })
  if (i.allowed_tenants?.length) {
    const tenants = await c.resolve(TENANT_MODULE).listTenants({ id: i.allowed_tenants }, { take: 100 })
    const bad = i.allowed_tenants.filter((id) => !isTestBusiness(tenants.find((t: any) => t.id === id)))
    if (bad.length) throw new FouladError("invalid_input", "Only internal test businesses can be allowed", { reason: "not_test_business", tenants: bad })
  }
  const { if_version: _v, resume, reason: _r, ...fields } = i
  const data: any = { ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)), ...(resume ? { suspended_at: null, suspended_reason: null } : {}), updated_by: actorId, version: (row?.version ?? 0) + 1 }
  const saved = row ? await s.updateAiExecutionControls({ id: row.id, ...data }) : await s.createAiExecutionControls({ key: "global", ...data })
  return controlView(saved)
}

/** Ledger totals for a period: overall, and by business, specialist, assignment and model (actual cost). */
export async function platformUsage(c: any, period = periodOf(new Date())) {
  const runs = await c.resolve(AI_EXECUTION_MODULE).listAiRuns({ period }, { take: 100000 })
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
  for (const r of runs) {
    add(by.business, r.tenant_id, r)
    add(by.specialist, r.specialist ?? "none", r)
    if (r.assignment_id) add(by.assignment, r.assignment_id, r)
    add(by.model, r.model, r)
  }
  const row = await currentControl(c)
  const ctl = row ? { ...CLOSED, ...row } : CLOSED
  const committed = Object.values(by.business).reduce((s: number, b: any) => s + b.used_usd_e4 + b.reserved_usd_e4, 0)
  return { period, committed_usd_e4: committed, effective_cap_usd_e4: effectiveCap(ctl), warning_level: warningLevel(ctl, committed), suspended_at: ctl.suspended_at ?? null, by }
}
