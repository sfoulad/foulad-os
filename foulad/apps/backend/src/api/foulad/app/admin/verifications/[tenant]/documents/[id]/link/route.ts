import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { documentLink } from "../../../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/admin/verifications/:tenant/documents/:id/link — 5-minute private link for the reviewer (Platform Admin). */
export const POST = appRoute({ superAdmin: true }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return documentLink(req.scope, ctx!.actor, t.id, req.params.id, `${req.protocol}://${req.get("host")}`)
})
