import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { documentLink } from "../../../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/businesses/:tenant/verification/documents/:id/link — a 5-minute private link to view the document (owner). */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  return documentLink(req.scope, ctx!.actor, t.id, req.params.id, `${req.protocol}://${req.get("host")}`)
})
