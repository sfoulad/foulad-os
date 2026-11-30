import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { listOptions } from "../../../../lib/foulad/capabilities/delivery"
import { deviceOptionIds, webDeliveryOptions } from "../../../../lib/foulad/store-delivery"

/**
 * GET /store/sedra/delivery-options — the delivery options and pickup points this business offers (enabled ones only,
 * never a vending machine's own option),
 * for product pages and checkout: { options: [{ id, kind, name, name_ar, description, amount, currency_code, pickup }] }.
 * Exact fees are still calculated on the cart at checkout.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    const [opts, devices] = await Promise.all([listOptions({ container: req.scope, tenantId: tenant.id, vendorId: null, actor: null }, tenant), deviceOptionIds(req.scope, tenant.id)])
    res.setHeader("Cache-Control", "public, max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    // Vending-machine options fulfil device sales only: never listed as web delivery (SFX-09).
    res.json({ options: webDeliveryOptions(opts as any[], devices).map(({ enabled: _e, ...o }: any) => o) })
  } catch (e) { sendError(res, e) }
}
