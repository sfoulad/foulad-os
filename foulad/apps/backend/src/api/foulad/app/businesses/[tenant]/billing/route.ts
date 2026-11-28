import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { billingOverview } from "../../../../../../lib/foulad/billing"

/** GET …/billing — this business's Sedra subscription: plan, price, status and invoices (managers). Sandbox: nothing is charged. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return billingOverview(req.scope, t.id)
})
