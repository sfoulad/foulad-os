import { appRoute } from "../../app/_route"
import { listSchemas } from "../../../../lib/foulad/address/schema"

/** GET /sedra/address/schemas — every country address schema (fields, labels, what delivery requires). Public. */
export const GET = appRoute({ auth: false }, async (req) => listSchemas(req.scope))
