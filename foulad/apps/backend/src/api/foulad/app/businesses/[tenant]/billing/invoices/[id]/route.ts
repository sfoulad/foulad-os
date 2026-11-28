import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { getInvoice } from "../../../../../../../../lib/foulad/billing"

/** GET …/billing/invoices/:id — one issued Sedra invoice (managers). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return { invoice: await getInvoice(req.scope, t.id, req.params.id) }
})
