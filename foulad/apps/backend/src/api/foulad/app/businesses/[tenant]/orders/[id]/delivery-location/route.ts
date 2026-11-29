import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { vendorScopeIn } from "../../../../../../../../lib/foulad/authz"
import { orderDeliveryLocation } from "../../../../../../../../lib/foulad/address/delivery"

/** GET /sedra/app/businesses/:tenant/orders/:id/delivery-location — delivery address, map point and directions for one of this business's orders. */
export const GET = appRoute({ limit: 120 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "operator")
  return orderDeliveryLocation(req.scope, { tenantId: t.id, vendorId: vendorScopeIn(ctx!.actor, t.id), actor: ctx!.actor }, req.params.id)
})
