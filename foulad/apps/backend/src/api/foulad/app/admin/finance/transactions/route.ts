import { appRoute } from "../../../_route"
import { parseFilters, salesTransactions } from "../../../../../../lib/foulad/reporting"

/** GET /sedra/app/admin/finance/transactions — the orders and reservations behind /finance/sales (same filters); limit (1-200), cursor, sort=created_at|-created_at|total|-total. */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => salesTransactions(req.scope, await parseFilters(req.scope, req.query as any)))
