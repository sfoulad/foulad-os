import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { MARKETPLACE_MODULE } from "../../../../../../../../modules/marketplace"

/** GET …/marketplace/operator/listings?status=pending_review — listings submitted to THIS marketplace (operator). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const m = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const status = (req.query as any).status
  return { listings: await (req.scope as any).resolve(MARKETPLACE_MODULE).listMarketplaceListings({ marketplace_tenant_id: m.id, ...(status ? { status } : {}) }, { take: 1000, order: { created_at: "ASC" } }) }
})
