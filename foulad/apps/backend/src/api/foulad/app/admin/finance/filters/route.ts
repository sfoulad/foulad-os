import { appRoute } from "../../../_route"
import { FILTER_METADATA, SALES_DEFINITIONS, COMMISSION_DEFINITIONS, SUBSCRIPTION_DEFINITIONS } from "../../../../../../lib/foulad/reporting"

/** GET /sedra/app/admin/finance/filters — supported filters, values, date semantics and metric definitions. */
export const GET = appRoute({}, async () => ({ filters: FILTER_METADATA, definitions: { sales: SALES_DEFINITIONS, commissions: COMMISSION_DEFINITIONS, subscriptions: SUBSCRIPTION_DEFINITIONS } }))
