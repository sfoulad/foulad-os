import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../../../../lib/foulad/admin-audit"
import { revokeConnection } from "../../../../../../../../../lib/foulad/ai-connections"

/** POST …/ai/connections/:id/revoke — disconnects the assistant immediately (owners). */
export const POST = appRoute({ limit: 20 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const r = await revokeConnection(req.scope, ctx!.actor, t.id, req.params.id)
  await audit(req.scope, ctx!.actor, t.id, "ai.connections.revoke", "sensitive", { id: req.params.id }, r)
  return r
})
