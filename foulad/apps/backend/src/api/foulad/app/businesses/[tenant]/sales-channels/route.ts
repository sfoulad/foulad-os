import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { moduleStates, salesChannelsFor } from "../../../../../../lib/foulad/business-modules"

/** GET /sedra/app/businesses/:tenant/sales-channels — where this business can sell, given its active modules (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return { tenant_id: t.id, sales_channels: salesChannelsFor((await moduleStates(req.scope, t.id)).modules) }
})
