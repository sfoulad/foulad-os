import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../lib/foulad/http"
import { customerDataExport } from "../../../../../lib/foulad/customers"

/** GET /store/sedra/account/data-export — a copy of the customer's data across Sedra stores. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try { res.setHeader("Cache-Control", "no-store"); res.json(await customerDataExport(req.scope, req.auth_context.actor_id)) } catch (e) { sendError(res, e) }
}
