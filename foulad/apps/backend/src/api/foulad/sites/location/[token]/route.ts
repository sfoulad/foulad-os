import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../lib/foulad/http"
import { sharedLocation } from "../../../../../lib/foulad/address/delivery"
import { rateLimit } from "../../../../../lib/foulad/rate-limit"
import { FouladError } from "../../../../../lib/foulad/errors"
import { clientIp } from "../../../../../lib/foulad/client-ip"

/** GET /sedra/sites/location/:token — a shared delivery location (courier view). Private, never cached, expires. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const ip = clientIp(req as any)
    if (!rateLimit(`loc-share:${ip}`, 60).allowed) throw new FouladError("rate_limited", "Too many requests")
    res.setHeader("Cache-Control", "private, no-store")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Robots-Tag", "noindex")
    res.json(await sharedLocation(req.scope, req.params.token))
  } catch (e) {
    sendError(res, e)
  }
}
