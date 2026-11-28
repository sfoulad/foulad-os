import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { storefrontProviders } from "../../../../lib/foulad/merchant-payments"

/** GET /store/sedra/payment-providers — payment providers this business offers at checkout (use instead of the region-wide list). */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    res.setHeader("Cache-Control", "private, max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    res.json({ payment_providers: await storefrontProviders(req.scope, tenant.id) })
  } catch (e) {
    sendError(res, e)
  }
}
