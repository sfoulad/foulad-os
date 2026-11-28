import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { authenticateDevice, recordDeviceEvent } from "../../../lib/foulad/devices"
import { sendError } from "../../../lib/foulad/http"
import { rateLimit } from "../../../lib/foulad/rate-limit"
import { FouladError } from "../../../lib/foulad/errors"

/** Wraps a device endpoint with authentication, replay protection, rate limit and event logging. */
export function deviceRoute(eventType: string | null, fn: (req: MedusaRequest, device: any) => Promise<any>) {
  return async (req: MedusaRequest, res: MedusaResponse) => {
    try {
      const { device, nonce } = await authenticateDevice(req.scope, req.headers as any, !!eventType)
      if (!rateLimit(`device:${device.id}`, 60).allowed) throw new FouladError("rate_limited", "Too many device requests")
      if (eventType) await recordDeviceEvent(req.scope, device, eventType, nonce, { params: req.params, body: req.body })
      res.json(await fn(req, device))
    } catch (e) {
      sendError(res, e)
    }
  }
}
