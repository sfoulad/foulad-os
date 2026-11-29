import { z } from "zod"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { redeemConnectCode } from "../../../../../lib/foulad/ai-connections"
import { rateLimit } from "../../../../../lib/foulad/rate-limit"
import { FouladError } from "../../../../../lib/foulad/errors"
import { sendError } from "../../../../../lib/foulad/http"

/**
 * POST /sedra/agent/connect/redeem { code, client_name? } — used by the Sedra MCP gateway's sign-in page.
 * Exchanges a one-time connect code (created by an owner in the Sedra app) for the assistant's credential.
 * Rate limited; codes are single use and expire after 10 minutes.
 */
const Body = z.object({ code: z.string().min(8).max(20), client_name: z.string().max(80).optional() }).strict()
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const ip = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0]
    const rl = rateLimit(`connect:${ip}`, 10)
    if (!rl.allowed) { res.setHeader("Retry-After", String(Math.ceil((rl.retryAfterMs ?? 60_000) / 1000))); throw new FouladError("rate_limited", "Too many attempts", { retry_after_ms: rl.retryAfterMs }) }
    const b = Body.safeParse(req.body ?? {})
    if (!b.success) throw new FouladError("invalid_input", "code is required")
    res.setHeader("Cache-Control", "no-store")
    res.json(await redeemConnectCode(req.scope, b.data.code, b.data.client_name))
  } catch (e) {
    sendError(res, e)
  }
}
