import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { applyToMarketplace } from "../../../../../../../lib/foulad/participation"
import { audit } from "../../../../../../../lib/foulad/admin-audit"
import { MARKETPLACE_MODULE } from "../../../../../../../modules/marketplace"

/** GET /sedra/app/businesses/:tenant/marketplace/participations — this business's marketplace memberships (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return { participations: await (req.scope as any).resolve(MARKETPLACE_MODULE).listMarketplaceParticipations({ merchant_tenant_id: t.id }, { take: 100, order: { created_at: "DESC" } }) }
})

/** POST /sedra/app/businesses/:tenant/marketplace/participations { marketplace, note? } — apply to sell in a marketplace (owner; entitlement marketplace_participation). */
export const POST = appRoute({ limit: 20, body: z.object({ marketplace: z.string().min(1), note: z.string().max(1000).optional() }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const r = await applyToMarketplace(req.scope, ctx!.actor, t.id, b.marketplace, b.note)
  await audit(req.scope, ctx!.actor, t.id, "marketplace.participation.apply", "write", b, { participation_id: r.id })
  return { participation: r }
})
