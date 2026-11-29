import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startOAuth } from "../../../../../../lib/foulad/customer-oauth"
import { sendError } from "../../../../../../lib/foulad/http"
import { FouladError } from "../../../../../../lib/foulad/errors"

/** GET /sedra/customer/auth/:provider/start?return_to= — redirects to Apple or Google (shopper sign-in). */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const p = req.params.provider
    if (p !== "apple" && p !== "google") throw new FouladError("not_found", "Unknown provider")
    res.setHeader("Cache-Control", "no-store")
    res.redirect(302, await startOAuth(req.scope, p, (req.query as any).return_to ?? null))
  } catch (e) { sendError(res, e) }
}
