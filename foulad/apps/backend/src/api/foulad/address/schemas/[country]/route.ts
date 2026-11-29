import { appRoute } from "../../../app/_route"
import { schemaFor } from "../../../../../lib/foulad/address/schema"

/** GET /sedra/address/schemas/:country — one country's address schema (falls back to the international schema). Public. */
export const GET = appRoute({ auth: false }, async (req) => ({ schema: await schemaFor(req.scope, String(req.params.country)) }))
