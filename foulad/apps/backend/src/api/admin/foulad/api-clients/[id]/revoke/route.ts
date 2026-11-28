import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../../lib/foulad/http"
import { revokeApiClient } from "../../../../../../lib/foulad/api-clients"
import { adminActor } from "../../../_helpers"

/** POST /admin/foulad/api-clients/:id/revoke — immediate, irreversible revocation. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    res.json(await revokeApiClient(req.scope, await adminActor(req), req.params.id))
  } catch (e) {
    sendError(res, e)
  }
}
