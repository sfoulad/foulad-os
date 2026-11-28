import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { issueInvoice } from "../../../../../../../../lib/foulad/billing"

/** POST /sedra/app/admin/billing/invoices/:id/issue { due_days? } — draft → open (platform admins). Audited. */
export const POST = appRoute({ superAdmin: true, limit: 30, body: z.object({ due_days: z.number().int().min(0).max(90).optional() }).strict() }, async (req, b, ctx) => {
  const invoice = await issueInvoice(req.scope, req.params.id, b.due_days ?? 14)
  await audit(req.scope, ctx!.actor, null, "admin.billing.invoice.issue", "write", { id: req.params.id }, { number: invoice.number })
  return { invoice }
})
