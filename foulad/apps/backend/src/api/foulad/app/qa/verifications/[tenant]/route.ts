import { appRoute } from "../../../_route"
import { qaReviewer, qaTenant } from "../../../../../../lib/foulad/onboarding/qa"
import { verificationView } from "../../../../../../lib/foulad/onboarding/verification"

/** GET /sedra/app/qa/verifications/:tenant — QA reviewer view of a TEST business's verification (test businesses only). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  await qaReviewer(req.scope, ctx!.actor)
  const t = await qaTenant(req.scope, req.params.tenant)
  return verificationView(req.scope, t.id, { forAdmin: true })
})
