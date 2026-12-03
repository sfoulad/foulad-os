import { appRoute } from "../_route"
import { catalog } from "../../../../lib/foulad/payment-providers"
import { providersFor } from "../../../../lib/foulad/live-payments"

/**
 * GET /sedra/app/payment-providers — gateways a business can connect, with form metadata (any signed-in user).
 * This route has no business in its path. Optional `?tenant=` (id or handle) names one, and only a member of it counts.
 * Prefer GET /sedra/app/businesses/:tenant/payment-providers. "live" is listed in `modes` only for a business on the
 * live allowlist (D18); with no business, or for any other, `modes` has no "live" (Connect stays off).
 */
export const GET = appRoute({}, async (req, _b, ctx) => ({ providers: await providersFor(req.scope, ctx!.actor, (req.query as any)?.tenant, catalog()) }))
