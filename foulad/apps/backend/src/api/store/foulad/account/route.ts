import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../lib/foulad/http"
import { customerAccount } from "../../../../lib/foulad/customers"

/** GET /store/sedra/account — the signed-in customer's Sedra account and the businesses they shop at (no merchant data). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try { res.setHeader("Cache-Control", "no-store"); res.json(await customerAccount(req.scope, req.auth_context.actor_id)) } catch (e) { sendError(res, e) }
}
