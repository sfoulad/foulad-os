import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../lib/foulad/http"
import { FouladError } from "../../../../../lib/foulad/errors"
import { resolveAddress } from "../../../../../lib/foulad/website-address"
import { publicVerification } from "../../../../../lib/foulad/onboarding/verification"
import { TENANT_MODULE } from "../../../../../modules/tenant"
import { isTestBusiness } from "../../../../../lib/foulad/test-business"

/**
 * GET /sedra/sites/verification/:address — public verification details for a Sedra website address (what the
 * badge shows when a customer taps it). Same privacy-safe fields as /store/sedra/verification.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const r = await resolveAddress(req.scope, req.params.address)
    const tenantId = r?.tenantId
    if (!tenantId) throw new FouladError("not_found", "Website not found")
    const t = await (req.scope as any).resolve(TENANT_MODULE).retrieveTenant(tenantId)
    if (t.status !== "active" || isTestBusiness(t)) throw new FouladError("not_found", "Website not found")
    res.setHeader("Cache-Control", "public, max-age=60")
    res.json({ verification: { ...(await publicVerification(req.scope, t)), storefront_name: t.name } })
  } catch (e) {
    sendError(res, e)
  }
}
