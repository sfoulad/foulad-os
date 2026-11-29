import { appRoute } from "../../_route"
import { qaReviewer } from "../../../../../lib/foulad/onboarding/qa"
import { compatibilityAudit } from "../../../../../lib/foulad/onboarding/provisioning"

/**
 * GET /sedra/app/qa/compatibility — counts only: are existing real businesses unaffected by the new rules?
 * No business names, ids or people. QA reviewer only.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  await qaReviewer(req.scope, ctx!.actor)
  const a = await compatibilityAudit(req.scope)
  const real = a.businesses.filter((b: any) => !b.is_test_business)
  return {
    policy: a.policy,
    real_businesses: real.length,
    real_can_transact_now: real.filter((b: any) => b.can_transact_now).length,
    real_reasons: real.reduce((m: any, b: any) => ({ ...m, [b.reason_now]: (m[b.reason_now] ?? 0) + 1 }), {}),
    real_self_service: real.filter((b: any) => b.self_service).length,
    real_staff_without_verified_phone: a.summary.real_staff_without_verified_phone,
  }
})
