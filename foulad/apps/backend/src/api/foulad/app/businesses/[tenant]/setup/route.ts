import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { readiness } from "../../../../../../lib/foulad/onboarding/readiness"

/** GET /sedra/app/businesses/:tenant/setup — setup checklist, launch readiness and next recommended actions. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return readiness(req.scope, t)
})
