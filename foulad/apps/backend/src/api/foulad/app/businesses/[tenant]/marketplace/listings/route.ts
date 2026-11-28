import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { submitListing } from "../../../../../../../lib/foulad/participation"
import { MARKETPLACE_MODULE } from "../../../../../../../modules/marketplace"

/** GET …/marketplace/listings?status= — this business's marketplace listings (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  const status = (req.query as any).status
  return { listings: await (req.scope as any).resolve(MARKETPLACE_MODULE).listMarketplaceListings({ merchant_tenant_id: t.id, ...(status ? { status } : {}) }, { take: 1000, order: { created_at: "DESC" } }) }
})

/** POST …/marketplace/listings { participation_id, kind: product|service, item_id } — ask to sell an item in the marketplace (manager). */
export const POST = appRoute(
  { limit: 60, body: z.object({ participation_id: z.string(), kind: z.enum(["product", "service"]), item_id: z.string() }).strict() },
  async (req, b, ctx) => {
    const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
    return { listing: await submitListing(req.scope, ctx!.actor, t.id, b.participation_id, b.kind, b.item_id) }
  }
)
