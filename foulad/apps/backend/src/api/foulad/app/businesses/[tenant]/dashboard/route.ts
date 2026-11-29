import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { buildDashboard } from "../../../../../../lib/foulad/dashboard"

/**
 * GET /sedra/app/businesses/:tenant/dashboard?from&to&timezone&environment — one call for the merchant Dashboard tab:
 * today and period sales per currency (never summed across currencies), counts, and what needs attention.
 * Merchant sales only; never Sedra revenue. environment defaults to production (sandbox orders excluded).
 */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return buildDashboard(req.scope, ctx!.actor, t, req.query as any)
})
