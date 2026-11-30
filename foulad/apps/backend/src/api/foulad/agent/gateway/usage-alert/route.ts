import { z } from "zod"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { FouladError } from "../../../../../lib/foulad/errors"
import { sendError } from "../../../../../lib/foulad/http"
import { verifiedGatewayUsageAlert } from "../../../../../lib/foulad/client-ip"
import { alertOnce } from "../../../../../lib/foulad/email-code-limits"

/**
 * POST /sedra/agent/gateway/usage-alert { day, percent, count, misses, allowance } — the Sedra MCP gateway only
 * (x-sedra-alert-ts, x-sedra-alert-sig = HMAC-SHA256(MCP_GATEWAY_SHARED_SECRET, "usage-alert:<day>:<percent>:<count>.<ts>"),
 * at most 60 s old). Its estimated Cloudflare Durable Object requests for the day crossed an alert percentage of the
 * daily allowance: one platform alert per day and percentage (app notification to platform administrators, log).
 */
const Body = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), percent: z.number().int().min(1).max(100), count: z.number().int().min(0),
  misses: z.number().int().min(0).optional(), allowance: z.number().int().min(1),
})
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const b = Body.safeParse(req.body ?? {})
    if (!b.success) throw new FouladError("invalid_input", "day, percent, count and allowance are required")
    const a = b.data
    if (!verifiedGatewayUsageAlert(req.headers as any, `${a.day}:${a.percent}:${a.count}`)) throw new FouladError("unauthenticated", "Not signed by the Sedra MCP gateway")
    await alertOnce(req.scope, `mcp_usage:${a.day}:${a.percent}`, `MCP gateway: ${a.percent}% of the daily Cloudflare allowance`,
      `The MCP gateway made about ${a.count} Durable Object requests on ${a.day} (UTC), ${a.percent}% of ${a.allowance}${a.misses ? `; ${a.misses} token lookups found nothing` : ""}. Check the gateway's mcp_token_check logs for throttled or forged tokens. Over the free allowance, further storage operations fail until 00:00 UTC.`)
    res.setHeader("Cache-Control", "no-store")
    res.json({ ok: true })
  } catch (e) {
    sendError(res, e)
  }
}
