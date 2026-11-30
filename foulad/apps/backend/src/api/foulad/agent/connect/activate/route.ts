import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { activateConnection } from "../../../../../lib/foulad/ai-authorization"
import { rateLimit } from "../../../../../lib/foulad/rate-limit"
import { FouladError } from "../../../../../lib/foulad/errors"
import { sendError } from "../../../../../lib/foulad/http"
import { clientIp } from "../../../../../lib/foulad/client-ip"

/**
 * POST /sedra/agent/connect/activate (Authorization: Bearer <pending AI credential>) — called by the Sedra MCP
 * gateway's token endpoint when the assistant exchanges the OAuth code of a consent approval. Until then the
 * connection is pending and its credential authenticates nowhere (including here, for anything but activation).
 * 200 { id, status: "active" } (also for an already active connection); 401 unknown credential; 409 revoked, or
 * pending_expired (never exchanged in time, now disconnected).
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const rl = rateLimit(`connect-activate:${clientIp(req as any)}`, 30)
    if (!rl.allowed) { res.setHeader("Retry-After", String(Math.ceil((rl.retryAfterMs ?? 60_000) / 1000))); throw new FouladError("rate_limited", "Too many attempts", { retry_after_ms: rl.retryAfterMs }) }
    res.setHeader("Cache-Control", "no-store")
    res.json(await activateConnection(req.scope, req.headers.authorization as string | undefined))
  } catch (e) {
    sendError(res, e)
  }
}
