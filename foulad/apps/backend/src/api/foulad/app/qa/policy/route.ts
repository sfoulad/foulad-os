import { appRoute } from "../../_route"
import { qaReviewer } from "../../../../../lib/foulad/onboarding/qa"
import { getPolicy, policyHistory } from "../../../../../lib/foulad/onboarding/policy"
import { phoneProviderStatus } from "../../../../../lib/foulad/onboarding/phone"

/** GET /sedra/app/qa/policy — read-only onboarding policy for QA acceptance (no actor ids, no secrets). QA reviewer only. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  await qaReviewer(req.scope, ctx!.actor)
  const p: any = await getPolicy(req.scope)
  const keys = ["registration_mode", "phone_requirement", "verification_enforcement", "free_business_limit", "free_plan_code", "phone_production_ready", "qa_plan_code", "qa_business_limit", "registry_live_lookups", "registry_providers", "delivery_address_enforcement", "legacy_verification_deadline"]
  return {
    policy: Object.fromEntries(keys.map((k) => [k, p[k]])),
    countries: p.countries.map((c: any) => ({ code: c.code, registration_enabled: c.registration_enabled, expiry_grace_days: c.expiry_grace_days, licence_types: c.licence_types.map((l: any) => l.key) })),
    phone_verification: phoneProviderStatus(),
    history: (await policyHistory(req.scope, undefined, 30)).map((h: any) => ({ key: h.key, changed_at: h.changed_at, by_system: String(h.changed_by).startsWith("system:") })),
  }
})
