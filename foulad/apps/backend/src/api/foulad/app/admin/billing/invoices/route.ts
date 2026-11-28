import { z } from "zod"
import { appRoute } from "../../../_route"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../../lib/foulad/pipeline"
import { audit } from "../../../../../../lib/foulad/admin-audit"
import { limitOf } from "../../../../../../lib/foulad/paging"
import { createInvoice, listInvoices } from "../../../../../../lib/foulad/billing"

/** GET /sedra/app/admin/billing/invoices?tenant_id&status&limit — Sedra invoices (platform admins). */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const q: any = req.query
  return { invoices: await listInvoices(req.scope, { tenant_id: q.tenant_id ? String(q.tenant_id) : undefined, status: q.status ? String(q.status) : undefined, limit: limitOf(q, 50) }) }
})

/** POST /sedra/app/admin/billing/invoices { tenant_id, period: "YYYY-MM" } — draft the period's invoice from the plan price (idempotent). Audited. */
export const POST = appRoute({ superAdmin: true, limit: 30, body: z.object({ tenant_id: z.string().min(3), period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).strict() }, async (req, b, ctx) => {
  const t = await resolveTenant(req.scope, b.tenant_id)
  if (!t) throw new FouladError("not_found", "Business not found")
  const r = await createInvoice(req.scope, t.id, b.period, `${ctx!.actor.type}:${ctx!.actor.id}`)
  if (!r.replayed) await audit(req.scope, ctx!.actor, t.id, "admin.billing.invoice.create", "write", b, { invoice_id: r.invoice.id, total: r.invoice.total })
  return r
})
