import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { periodOf } from "../../../../../../../lib/foulad/paging"
import { merchantPaymentSummary } from "../../../../../../../lib/foulad/merchant-payments"

/** GET …/payments/summary?from&to — received payments by currency and provider (merchant ledger; managers). */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return merchantPaymentSummary(req.scope, t.id, periodOf(req.query, 30))
})
