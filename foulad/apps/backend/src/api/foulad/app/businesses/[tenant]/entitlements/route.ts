import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { entitlementsOf } from "../../../../../../lib/foulad/business-modules"

/** GET /sedra/app/businesses/:tenant/entitlements — plan, modules, features, limits and active overrides (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return { tenant_id: t.id, ...(await entitlementsOf(req.scope, t.id)) }
})
