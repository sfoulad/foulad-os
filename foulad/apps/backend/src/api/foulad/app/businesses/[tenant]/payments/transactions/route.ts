import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { beforeFrom, limitOf, periodOf } from "../../../../../../../lib/foulad/paging"
import { merchantTransactions } from "../../../../../../../lib/foulad/merchant-payments"

/** GET …/payments/transactions?from&to&limit&cursor — customer payments this business received (merchant ledger; managers). */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const p = periodOf(req.query, 90)
  return merchantTransactions(req.scope, t.id, { ...p, limit: limitOf(req.query, 50), before: beforeFrom(req.query) ?? undefined })
})
