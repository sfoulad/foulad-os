/**
 * Admission and suspension rules for native AI execution (pure; docs/native-ai-execution.md §4).
 * All amounts are usd_e4 (10000 = $1.00).
 */
export type Control = {
  enabled: boolean
  allowed_tenants: string[] | null
  period_credit_usd_e4: number | null
  safety_margin_usd_e4: number | null
  platform_ceiling_usd_e4: number | null
  tenant_ceiling_usd_e4: number
  tenant_ceilings: Record<string, number> | null
  run_ceiling_usd_e4: number
  suspended_at: Date | string | null
  suspended_reason: string | null
  model_prices?: Record<string, { input: number; output: number; cache_read: number; cache_write: number }> | null
  warned_level?: number | null
  warned_period?: string | null
}

export const CLOSED: Control = {
  enabled: false, allowed_tenants: [], period_credit_usd_e4: null, safety_margin_usd_e4: null, platform_ceiling_usd_e4: null,
  tenant_ceiling_usd_e4: 50000, tenant_ceilings: null, run_ceiling_usd_e4: 10000, suspended_at: null, suspended_reason: null,
  model_prices: null, warned_level: null, warned_period: null,
}

/**
 * Owner parameters (2026-11-30): execution may use at most 80% of the verified monthly included credits; the other
 * 20% is a reserve execution never touches. One shared pool for all specialists; per-business ceilings still apply.
 * Warnings are raised at 50%, 75% and 90% of the 80% ceiling (40%, 60% and 72% of the credits).
 */
export const MAX_SHARE_OF_CREDITS = 0.8
export const WARNING_LEVELS = [50, 75, 90] as const

export type Denial =
  | "disabled_by_environment" | "disabled" | "not_allowed" | "not_test_business" | "suspended" | "credits_unverified"
  | "run_ceiling" | "platform_ceiling" | "ai_budget_exhausted"

/** Deploy-level kill switch: nothing runs unless the backend's environment says SEDRA_NATIVE_AI=enabled. */
export const envEnabled = (env: Record<string, string | undefined> = process.env) => env.SEDRA_NATIVE_AI === "enabled"

/** The ceiling execution may never pass: the lower of the owner's ceiling and the credits minus the safety margin. */
export function effectiveCap(c: Control): number | null {
  if (c.period_credit_usd_e4 == null || c.period_credit_usd_e4 <= 0) return null
  // The reserve is never below 20%: a smaller configured margin is ignored, a larger one is honoured.
  const floor = Math.ceil(c.period_credit_usd_e4 * (1 - MAX_SHARE_OF_CREDITS))
  const margin = Math.max(floor, c.safety_margin_usd_e4 ?? floor)
  const cap = c.period_credit_usd_e4 - margin
  return Math.max(0, c.platform_ceiling_usd_e4 == null ? cap : Math.min(cap, c.platform_ceiling_usd_e4))
}

/** Highest warning level (percent of the effective cap) the committed spend has reached, or null. */
export function warningLevel(c: Control, platformCommitted: number): number | null {
  const cap = effectiveCap(c)
  if (!cap) return null
  const pct = (platformCommitted / cap) * 100
  return [...WARNING_LEVELS].reverse().find((l) => pct >= l) ?? null
}

/** Business-level warning for the app: approaching (>= 80% of its cap) or reached. */
export function tenantWarning(used: number, cap: number): "approaching_cap" | "cap_reached" | null {
  if (cap <= 0 || used >= cap) return "cap_reached"
  return used >= cap * 0.8 ? "approaching_cap" : null
}

export const tenantCeiling = (c: Control, tenantId: string) => c.tenant_ceilings?.[tenantId] ?? c.tenant_ceiling_usd_e4

/** Whether a business may use native execution at all (no amounts involved). */
export function eligibility(c: Control, t: { id: string; is_test_business: boolean }, env = process.env): Denial | null {
  if (!envEnabled(env)) return "disabled_by_environment"
  if (!c.enabled) return "disabled"
  if (!(c.allowed_tenants ?? []).includes(t.id)) return "not_allowed"
  if (!t.is_test_business) return "not_test_business"
  if (c.suspended_at) return "suspended"
  if (effectiveCap(c) == null) return "credits_unverified"
  return null
}

export type Totals = { platform_committed_usd_e4: number; tenant_committed_usd_e4: number }

/**
 * Admission of one run with a worst-case reservation `estimate`. `committed` counts settled actual cost plus open
 * reservations in the period. `suspend` is set when the platform cap itself is the reason, so execution stops for
 * everyone before the credits are exhausted.
 */
export function admit(c: Control, t: { id: string; is_test_business: boolean }, totals: Totals, estimate: number, env = process.env): { ok: true } | { ok: false; reason: Denial; suspend?: string } {
  const e = eligibility(c, t, env)
  if (e) return { ok: false, reason: e }
  if (estimate > c.run_ceiling_usd_e4) return { ok: false, reason: "run_ceiling" }
  const cap = effectiveCap(c)!
  if (totals.platform_committed_usd_e4 + estimate > cap) return { ok: false, reason: "platform_ceiling", suspend: "credit_safety_margin" }
  if (totals.tenant_committed_usd_e4 + estimate > tenantCeiling(c, t.id)) return { ok: false, reason: "ai_budget_exhausted" }
  return { ok: true }
}

/**
 * After every settlement: suspend when the 80% ceiling is reached, and already when the headroom below it can no
 * longer hold one maximum-size run, so no run can ever cross it (the 20% reserve stays untouched).
 */
export function shouldSuspend(c: Control, platformCommitted: number): string | null {
  const cap = effectiveCap(c)
  if (cap == null) return null
  if (platformCommitted >= cap) return "credit_ceiling_reached"
  return cap - platformCommitted < c.run_ceiling_usd_e4 ? "credit_safety_margin" : null
}

export const periodOf = (d: Date) => d.toISOString().slice(0, 7)
