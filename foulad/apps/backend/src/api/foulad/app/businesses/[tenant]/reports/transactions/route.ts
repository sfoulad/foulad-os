import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { parseFilters, salesTransactions } from "../../../../../../../lib/foulad/reporting"

/** GET /sedra/app/businesses/{tenant}/reports/transactions — orders and reservations behind this business's sales report. */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return salesTransactions(req.scope, await parseFilters(req.scope, { ...(req.query as any), tenant: undefined, timezone: (req.query as any).timezone ?? t.timezone }, t.id))
})
