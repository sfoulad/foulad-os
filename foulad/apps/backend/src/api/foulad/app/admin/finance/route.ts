import { appRoute } from "../../_route"
import { periodOf } from "../../../../../lib/foulad/paging"
import { financeSummary } from "../../../../../lib/foulad/analytics"
import { commissionsReport, parseFilters, platformOverview, salesReport, subscriptionsReport } from "../../../../../lib/foulad/reporting"

/**
 * GET /sedra/app/admin/finance?from&to — separated ledgers: merchant sales, marketplace shares, Sedra platform revenue.
 * The original fields (period, merchant_sales, marketplace, sedra_platform_revenue) are unchanged and unfiltered.
 * Additive: reports { merchant_sales, subscriptions, marketplace_commissions, sedra_platform } built with the shared
 * filters (timezone, interval, environment, tenant, currency, channel, ...; see /sedra/app/admin/finance/filters).
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const legacy = await financeSummary(req.scope, periodOf(req.query, 30))
  const f = await parseFilters(req.scope, req.query as any)
  const [sales, subscriptions, commissions, platform] = await Promise.all([
    salesReport(req.scope, f), subscriptionsReport(req.scope, f), commissionsReport(req.scope, f), platformOverview(req.scope, f),
  ])
  return { ...legacy, reports: { merchant_sales: sales, subscriptions, marketplace_commissions: commissions, sedra_platform: platform } }
})
