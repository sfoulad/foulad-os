import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { parseFilters, salesReport } from "../../../../../../../lib/foulad/reporting"

/** GET /sedra/app/businesses/{tenant}/reports/sales — this business's sales report (same filters and definitions as the platform report; tenant fixed). */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  const f = await parseFilters(req.scope, { ...(req.query as any), tenant: undefined, timezone: (req.query as any).timezone ?? t.timezone }, t.id)
  return salesReport(req.scope, f)
})
