import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { sendError } from "../../../../../../lib/foulad/http"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { AddressInput } from "../../../../../../lib/foulad/address/core"
import { setCartDeliveryAddress } from "../../../../../../lib/foulad/address/delivery"
import { rateLimit } from "../../../../../../lib/foulad/rate-limit"

const Body = z.object({ address: AddressInput.optional(), address_id: z.string().max(64).optional() }).strict()

/**
 * POST /store/sedra/carts/:id/delivery-address — sets the cart's structured delivery address (or a saved address of
 * the signed-in customer). Validates with the country schema; Bahrain delivery needs building, road, block,
 * recipient, contact number and a confirmed map pin. Returns ok, errors[], warnings[] and the normalized address.
 * Phone verification is never required from shoppers.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    // TODO(clientIp): switch to the Core-wide clientIp() helper (MCP workstream); cf-connecting-ip and x-forwarded-for are spoofable when the origin is reached directly.
    const ip = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0]
    if (!rateLimit(`cart-addr:${ip}`, 30).allowed) throw new FouladError("rate_limited", "Too many requests")
    const p = Body.safeParse(req.body ?? {})
    if (!p.success) throw new FouladError("invalid_input", "Invalid address", z.treeifyError(p.error))
    const ctx = (req as any).auth_context
    const customerId = ctx?.actor_type === "customer" ? ctx.actor_id : null
    res.setHeader("Cache-Control", "no-store")
    res.json(await setCartDeliveryAddress(req.scope, req.params.id, p.data as any, customerId))
  } catch (e) {
    sendError(res, e)
  }
}
