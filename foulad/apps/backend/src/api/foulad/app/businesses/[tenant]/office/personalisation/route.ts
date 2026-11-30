import { appRoute } from "../../../../_route"
import { runCap } from "../../../../_cap"

/** GET /sedra/app/businesses/:tenant/office/personalisation — specialists' names and looks, seasonal decorations. */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => runCap(req, ctx, "office.personalisation.get", {}))
/** POST … { specialists?: { [key]: { display_name?, palette? } | null }, seasonal_decorations? } — managers and owners. */
export const POST = appRoute({ limit: 30 }, async (req, b: any, ctx) => runCap(req, ctx, "office.personalisation.set", b ?? {}, { write: true }))
