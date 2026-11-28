import { appRoute } from "../../../../../_route"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { voidInvoice } from "../../../../../../../../lib/foulad/billing"

/** POST /sedra/app/admin/billing/invoices/:id/void — void a draft or open invoice (platform admins). Audited. */
export const POST = appRoute({ superAdmin: true, limit: 30 }, async (req, _b, ctx) => {
  const invoice = await voidInvoice(req.scope, req.params.id)
  await audit(req.scope, ctx!.actor, null, "admin.billing.invoice.void", "write", { id: req.params.id }, { number: invoice.number })
  return { invoice }
})
