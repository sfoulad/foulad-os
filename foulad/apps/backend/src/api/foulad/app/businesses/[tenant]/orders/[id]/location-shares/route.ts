import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { vendorScopeIn } from "../../../../../../../../lib/foulad/authz"
import { createLocationShare, listLocationShares } from "../../../../../../../../lib/foulad/address/delivery"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"

/** GET /sedra/app/businesses/:tenant/orders/:id/location-shares — links shared for this order's delivery location. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return { shares: await listLocationShares(req.scope, { tenantId: t.id, vendorId: vendorScopeIn(ctx!.actor, t.id) }, req.params.id) }
})

/**
 * POST /sedra/app/businesses/:tenant/orders/:id/location-shares { hours?: 1-72 (default 24), include_contact? } —
 * a secure, expiring, revocable link to the delivery location for a courier. Contact details only when chosen.
 */
export const POST = appRoute({ limit: 30, body: z.object({ hours: z.number().int().min(1).max(72).optional(), include_contact: z.boolean().optional() }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const r = await createLocationShare(req.scope, ctx!.actor, { tenantId: t.id, vendorId: vendorScopeIn(ctx!.actor, t.id) }, req.params.id, b)
  await audit(req.scope, ctx!.actor, t.id, "orders.delivery_location.share", "sensitive", { order_id: req.params.id, hours: b.hours ?? 24, include_contact: !!b.include_contact }, { share_id: r.id })
  return r
})
