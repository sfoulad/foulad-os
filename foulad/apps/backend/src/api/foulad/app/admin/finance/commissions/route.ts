import { appRoute } from "../../../_route"
import { parseFilters, commissionsReport } from "../../../../../../lib/foulad/reporting"

/**
 * GET /sedra/app/admin/finance/commissions — Marketplace commissions: volume, commission base, commission earned by Sedra vs merchant-run marketplaces, reversals, vendor earnings and settlement status.
 * Filters: from, to (ISO; from inclusive, to exclusive), timezone (IANA, default UTC), interval=day|week|month|quarter|year,
 * environment=production|sandbox, tenant, currency, channel, category=product|reservation, payment_provider, payment_status,
 * marketplace, vendor, settlement_status, plan, status, invoice_status. See GET /sedra/app/admin/finance/filters.
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const f = await parseFilters(req.scope, req.query as any)
  return commissionsReport(req.scope, f)
})
