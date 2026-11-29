import { appRoute } from "../../../../../../../_route"
import { tenantFor } from "../../../../../../../../../../lib/foulad/tenant-access"
import { revokeLocationShare } from "../../../../../../../../../../lib/foulad/address/delivery"

/** POST /sedra/app/businesses/:tenant/orders/:id/location-shares/:share/revoke — stop a shared location link now. */
export const POST = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return revokeLocationShare(req.scope, t.id, req.params.share)
})
