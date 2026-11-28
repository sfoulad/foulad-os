import { appRoute } from "../../../_route"
import { platformCustomer } from "../../../../../../lib/foulad/customers"

/** GET /sedra/app/admin/customers/{id} — identity plus the businesses the customer is related to (counts and dates only). */
export const GET = appRoute({ superAdmin: true }, async (req, _b, ctx) => platformCustomer(req.scope, ctx!.actor, String(req.params.id)))
