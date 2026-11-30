import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { PHONE_COUNTRIES, SMS_FREE_PER_DAY_NOTE, SMS_PRICES_CHECKED_AT, SMS_PRICES_SOURCE } from "./countries"
import { counters, utcDay, utcMonth } from "./counters"
import { currentPhoneMode } from "./flow"
import { closeBreaker, settingsHistory, updatePhoneSmsSettings, type PhoneSmsSettings } from "./settings"

/**
 * Platform-admin view of shopper phone SMS (routes under /admin/sedra/shopper-phone, platform administrators only).
 * Counts are Sedra's own counts of SMS it asked Firebase to send (refunded when Firebase refused the request), per
 * UTC day and month. Costs are ESTIMATES from the verified price list in countries.ts; Google Cloud Billing is the
 * authority.
 */
type C = any
const round = (n: number) => Math.round(n * 10_000) / 10_000

export async function phoneSmsOverview(c: C, env = process.env) {
  const { mode, reasons, settings, breaker } = await currentPhoneMode(c, env)
  const day = utcDay(), month = utcMonth()
  const keys = [`g:d:${day}`, `g:m:${month}`, "g:burst", ...PHONE_COUNTRIES.flatMap((x) => [`c:${x.iso2}:d:${day}`, `c:${x.iso2}:m:${month}`])]
  const n = await counters().read(c, keys)
  const by = (period: "d" | "m", stamp: string) => PHONE_COUNTRIES.map((x) => {
    const sent = n[`c:${x.iso2}:${period}:${stamp}`] ?? 0
    return { country: x.iso2, sent, price_usd: x.price_usd, estimated_cost_usd: round(sent * x.price_usd) }
  })
  const dayRows = by("d", day), monthRows = by("m", month)
  const total = (rows: { estimated_cost_usd: number }[]) => round(rows.reduce((a, r) => a + r.estimated_cost_usd, 0))
  return {
    availability: { status: mode, production: mode === "production", reasons },
    activation: { sms_enabled: settings.sms_enabled, production_flag: env.SEDRA_PHONE_PRODUCTION === "1" },
    settings,
    circuit_breaker: { open: !!breaker.open_until && Date.parse(breaker.open_until) > Date.now(), ...breaker, sent_last_10_minutes: n["g:burst"] ?? 0 },
    usage: {
      day: { date: day, sent: n[`g:d:${day}`] ?? 0, limit: settings.daily_limit, by_country: dayRows },
      month: { month, sent: n[`g:m:${month}`] ?? 0, limit: settings.monthly_limit, by_country: monthRows },
    },
    estimated_cost: {
      label: "estimate",
      currency: "USD",
      day_gross_usd: total(dayRows),
      month_gross_usd: total(monthRows),
      note: `${SMS_FREE_PER_DAY_NOTE} Gross figures ignore that allowance; Google Cloud Billing is authoritative.`,
      prices_checked_at: SMS_PRICES_CHECKED_AT,
      prices_source: SMS_PRICES_SOURCE,
    },
    history: await settingsHistory(c, 20),
  }
}

async function audit(c: C, actorId: string, capability: string, detail: Record<string, unknown>) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "user", actor_id: actorId, tenant_id: null, capability, action_class: "sensitive", status: "success", channel: "admin", input_redacted: detail as any, result_summary: null, duration_ms: 0 })
  } catch {}
}

export async function adminUpdatePhoneSms(c: C, actorId: string, patch: Partial<PhoneSmsSettings>, reason?: string | null) {
  const settings = await updatePhoneSmsSettings(c, actorId, patch, reason)
  await audit(c, actorId, "platform.shopper_phone.settings", { patch, reason: reason ?? null })
  return settings
}

export async function adminResetBreaker(c: C, actorId: string, reason?: string | null) {
  await closeBreaker(c, actorId, reason)
  await audit(c, actorId, "platform.shopper_phone.breaker_reset", { reason: reason ?? null })
}
