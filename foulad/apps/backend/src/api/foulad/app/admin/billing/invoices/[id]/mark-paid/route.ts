import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { markPaid } from "../../../../../../../../lib/foulad/billing"

/** POST /sedra/app/admin/billing/invoices/:id/mark-paid { method, reference? } — record payment and write the platform ledger (platform admins). Sandbox invoices accept only "sandbox". Audited. */
export const POST = appRoute({ superAdmin: true, limit: 30, body: z.object({ method: z.enum(["sandbox", "bank_transfer"]), reference: z.string().max(120).optional() }).strict() }, async (req, b, ctx) => {
  const invoice = await markPaid(req.scope, req.params.id, b, `${ctx!.actor.type}:${ctx!.actor.id}`)
  await audit(req.scope, ctx!.actor, null, "admin.billing.invoice.paid", "sensitive", { id: req.params.id, method: b.method }, { number: invoice.number, total: invoice.total })
  return { invoice }
})
