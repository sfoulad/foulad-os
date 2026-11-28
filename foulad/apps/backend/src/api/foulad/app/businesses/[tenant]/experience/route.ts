import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { experienceFor } from "../../../../../../lib/foulad/business-modules"

/**
 * GET /sedra/app/businesses/:tenant/experience — authoritative screen list for the app:
 * active modules ∩ entitlements ∩ the caller's role. The app should render only screens listed here.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return experienceFor(req.scope, ctx!.actor, t.id)
})
