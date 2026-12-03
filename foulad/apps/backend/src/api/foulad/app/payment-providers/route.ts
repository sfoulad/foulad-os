import { appRoute } from "../_route"
import { catalog } from "../../../../lib/foulad/payment-providers"
import { withLiveModes } from "../../../../lib/foulad/live-payments"
import { tenantFor } from "../../../../lib/foulad/tenant-access"

/**
 * GET /sedra/app/payment-providers — gateways a business can connect, with form metadata (any signed-in user).
 * Query `tenant` (business id or handle): "live" is listed in `modes` only for a business on the live allowlist
 * (D18). Without `tenant`, or for any other business, `modes` has no "live" (Connect stays off).
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const ref = (req.query as any)?.tenant
  const t = typeof ref === "string" && ref ? await tenantFor(req.scope, ctx!.actor, ref, "viewer") : null
  return { providers: withLiveModes(catalog(), t) }
})
