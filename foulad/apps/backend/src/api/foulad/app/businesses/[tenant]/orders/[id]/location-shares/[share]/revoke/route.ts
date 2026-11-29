import { appRoute } from "../../../../../../../_route"
import { tenantFor } from "../../../../../../../../../../lib/foulad/tenant-access"
import { revokeLocationShare } from "../../../../../../../../../../lib/foulad/address/delivery"
import { audit } from "../../../../../../../../../../lib/foulad/admin-audit"

/** POST /sedra/app/businesses/:tenant/orders/:id/location-shares/:share/revoke — stop a shared location link now. */
export const POST = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const r = await revokeLocationShare(req.scope, t.id, req.params.id, req.params.share)
  await audit(req.scope, ctx!.actor, t.id, "orders.delivery_location.share_revoke", "sensitive", { order_id: req.params.id }, { share_id: r.id })
  return r
})
