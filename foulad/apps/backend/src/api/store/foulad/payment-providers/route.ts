import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { storefrontProviders } from "../../../../lib/foulad/merchant-payments"
import { checkoutOfflineMethods } from "../../../../lib/foulad/offline-payments"

/**
 * GET /store/sedra/payment-providers — payment providers this business offers at checkout (use instead of the region-wide list).
 * `offline_methods` (additive): enabled offline methods with customer instructions; `applies_to` is delivery, pickup or any.
 * Pay with provider_id pp_offline_sedra and session data { method }.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    res.setHeader("Cache-Control", "private, max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    res.json({ payment_providers: await storefrontProviders(req.scope, tenant.id), offline_methods: checkoutOfflineMethods(tenant) })
  } catch (e) {
    sendError(res, e)
  }
}
