import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { revokeApiClient } from "../../../../../../../../lib/foulad/api-clients"
import { TENANT_MODULE } from "../../../../../../../../modules/tenant"
import { FouladError } from "../../../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"

/** POST /sedra/app/businesses/:tenant/api-clients/:id/revoke — immediate, irreversible (owners). */
export const POST = appRoute({ limit: 20 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const members = await req.scope.resolve(TENANT_MODULE).listTenantMembers({ actor_type: "api_client", actor_id: req.params.id, tenant_id: t.id }, { take: 1 })
  if (!members.length) throw new FouladError("not_found", "API client not found")
  const r = await revokeApiClient(req.scope, ctx!.actor, req.params.id)
  await audit(req.scope, ctx!.actor, t.id, "api_clients.revoke", "sensitive", { id: req.params.id }, r)
  return r
})
