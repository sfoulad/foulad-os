import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../../lib/foulad/http"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { hasRole } from "../../../../../../lib/foulad/authz"
import { TENANT_MODULE } from "../../../../../../modules/tenant"
import { adminActor } from "../../../_helpers"

/** POST /admin/foulad/api-clients/:id/revoke — immediate, irreversible revocation. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const svc = (req.scope as any).resolve(TENANT_MODULE)
    const [client] = await svc.listApiClients({ id: req.params.id }, { take: 1 })
    if (!client) throw new FouladError("not_found", "API client not found")
    const members = await svc.listTenantMembers({ actor_type: "api_client", actor_id: client.id })
    if (!actor.platformAdmin && !members.some((m: any) => hasRole(actor, m.tenant_id, "owner"))) throw new FouladError("not_found", "API client not found")
    await svc.updateApiClients({ id: client.id, status: "revoked" })
    res.json({ id: client.id, status: "revoked" })
  } catch (e) {
    sendError(res, e)
  }
}
