import { appRoute } from "../../_route"
import { FouladError } from "../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../lib/foulad/pipeline"
import { periodOf } from "../../../../../lib/foulad/paging"
import { salesByBusiness, salesSeries, type Interval } from "../../../../../lib/foulad/analytics"

/**
 * GET /sedra/app/admin/analytics?from&to&interval=day|week|month&tenant=
 * Merchant sales (GMV) over time and by business, from single aggregate queries. Amounts are decimal strings.
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const q = req.query as Record<string, string | undefined>
  const period = periodOf(q, 30)
  const interval = (q.interval ?? "day") as Interval
  if (!["day", "week", "month"].includes(interval)) throw new FouladError("invalid_input", "interval must be day, week or month")
  let tenantId: string | undefined
  if (q.tenant) {
    const t = await resolveTenant(req.scope, q.tenant)
    if (!t) throw new FouladError("not_found", "Business not found")
    tenantId = t.id
  }
  const [series, by_business] = await Promise.all([
    salesSeries(req.scope, { ...period, interval, tenantId }),
    tenantId ? Promise.resolve(undefined) : salesByBusiness(req.scope, period),
  ])
  return {
    period: { from: period.from.toISOString(), to: period.to.toISOString(), interval },
    note: "Merchant sales (GMV), not Sedra revenue. Canceled and draft orders excluded. Buckets are UTC.",
    series,
    ...(by_business ? { by_business } : {}),
  }
})
