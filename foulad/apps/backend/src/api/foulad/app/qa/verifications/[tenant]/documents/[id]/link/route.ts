import { appRoute } from "../../../../../../_route"
import { qaReviewer, qaTenant } from "../../../../../../../../../lib/foulad/onboarding/qa"
import { documentLink } from "../../../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/qa/verifications/:tenant/documents/:id/link — 5-minute reviewer link; TEST businesses only. */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const reviewer = await qaReviewer(req.scope, ctx!.actor)
  const t = await qaTenant(req.scope, req.params.tenant)
  return documentLink(req.scope, reviewer as any, t.id, req.params.id, `${req.protocol}://${req.get("host")}`)
})
