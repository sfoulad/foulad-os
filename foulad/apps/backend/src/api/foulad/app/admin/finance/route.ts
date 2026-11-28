import { appRoute } from "../../_route"
import { periodOf } from "../../../../../lib/foulad/paging"
import { financeSummary } from "../../../../../lib/foulad/analytics"

/** GET /sedra/app/admin/finance?from&to — separated ledgers: merchant sales, marketplace shares, Sedra platform revenue. */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => financeSummary(req.scope, periodOf(req.query, 30)))
