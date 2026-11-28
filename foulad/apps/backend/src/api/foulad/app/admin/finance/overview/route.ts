import { appRoute } from "../../../_route"
import { parseFilters, platformOverview } from "../../../../../../lib/foulad/reporting"

/**
 * GET /sedra/app/admin/finance/overview — Sedra's own revenue: subscription revenue and Sedra Marketplace commission per currency; excludes merchant sales and vendor payables.
 * Filters: from, to (ISO; from inclusive, to exclusive), timezone (IANA, default UTC), interval=day|week|month|quarter|year,
 * environment=production|sandbox, tenant, currency, channel, category=product|reservation, payment_provider, payment_status,
 * marketplace, vendor, settlement_status, plan, status, invoice_status. See GET /sedra/app/admin/finance/filters.
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const f = await parseFilters(req.scope, req.query as any)
  return platformOverview(req.scope, f)
})
