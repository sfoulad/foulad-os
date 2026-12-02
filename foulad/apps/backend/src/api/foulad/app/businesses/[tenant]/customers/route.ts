import { appRoute } from "../../../_route"
import { assertNotVendorSeat, tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { businessCustomers } from "../../../../../../lib/foulad/customers"

/**
 * GET /sedra/app/businesses/{tenant}/customers?q&limit&cursor — this business's customers only (members).
 * Contact details are masked below manager (contact_masked). Counts and totals cover this business only.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  assertNotVendorSeat(ctx!.actor, t.id)
  return { tenant_id: t.id, ...(await businessCustomers(req.scope, ctx!.actor, t.id, req.query as any)) }
})
