import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { publicVerification } from "../../../../lib/foulad/onboarding/verification"

/**
 * GET /store/sedra/verification — the Sedra Verified Business badge for this storefront (publishable key).
 * Privacy-safe: registered legal name, public licence reference, country, status, last verification date and the
 * official registry link. Never documents, people, contacts or internal notes. Computed live, so it always
 * reflects the current status; themes and AI customization cannot change it. Short public cache.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    res.setHeader("Cache-Control", "public, max-age=60")
    res.json({ verification: { ...(await publicVerification(req.scope, tenant)), storefront_name: tenant.name } })
  } catch (e) {
    sendError(res, e)
  }
}
