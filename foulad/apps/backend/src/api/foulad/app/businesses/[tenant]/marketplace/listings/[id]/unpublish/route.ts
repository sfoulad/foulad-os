import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { unpublishListing } from "../../../../../../../../../lib/foulad/participation"

/** POST …/marketplace/listings/:id/unpublish — stop selling an item in the marketplace (manager of the business or the operator). */
export const POST = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return { listing: await unpublishListing(req.scope, ctx!.actor, req.params.id) }
})
