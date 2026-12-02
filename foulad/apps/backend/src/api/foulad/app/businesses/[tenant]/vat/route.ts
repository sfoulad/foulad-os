import { z } from "zod"
import { appRoute } from "../../../_route"
import { assertNotVendorSeat, tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../lib/foulad/admin-audit"
import { recalcAfterVatChange, setVatRegistration, vatAuditOf, vatRegistrationOf } from "../../../../../../lib/foulad/vat"

/**
 * GET  …/vat — the business's VAT registration { registered, number } (team members; also in GET checkout-settings).
 * POST …/vat { registered: boolean, number?: string | null } — owner (or platform admin) only. Audited.
 *      number: the 15-digit NBR VAT account number (spaces and hyphens ignored).
 * VAT is added at checkout only for registered businesses; the default is not registered. Orders already placed keep
 * the tax they were placed with.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "viewer")
  assertNotVendorSeat(ctx!.actor, t.id)
  return { vat: vatRegistrationOf(t) }
})

export const POST = appRoute(
  { limit: 30, body: z.object({ registered: z.boolean(), number: z.string().max(40).nullable().optional() }).strict() },
  async (req, b, ctx) => {
    const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
    const r = await setVatRegistration(req.scope, t.id, b, `${ctx!.actor.type}:${ctx!.actor.id}`)
    // The audit keeps whether a number was set, never the number (O1).
    await audit(req.scope, ctx!.actor, t.id, "business.vat.set", "sensitive", vatAuditOf(b), { previous: vatAuditOf(r.previous), vat: vatAuditOf(r.vat) })
    // Open carts priced under the old status are recalculated in the background (not awaited; errors are logged).
    if (r.changed) void recalcAfterVatChange(req.scope, t.id)
    return { vat: r.vat }
  }
)
