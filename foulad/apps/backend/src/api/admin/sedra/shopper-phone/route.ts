import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../lib/foulad/http"
import { phoneSmsOverview } from "../../../../lib/foulad/shopper-phone/admin"
import { adminActor, requirePlatformAdmin } from "../../foulad/_helpers"

/**
 * GET /admin/sedra/shopper-phone — platform administrators only (platformAdminGuard on /admin*, RBAC authorize in
 * middlewares.ts, and this check): true availability with reasons, activation, limits, SMS sent today and this month
 * per country, ESTIMATED cost from the verified price list, circuit breaker and settings history. ADR 0018.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    requirePlatformAdmin(await adminActor(req))
    res.setHeader("Cache-Control", "no-store")
    res.json(await phoneSmsOverview(req.scope))
  } catch (e) {
    sendError(res, e)
  }
}
