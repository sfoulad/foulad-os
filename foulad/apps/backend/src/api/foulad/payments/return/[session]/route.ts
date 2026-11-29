import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { rateLimit } from "../../../../../lib/foulad/rate-limit"
import { accountById, recordEventOnce, returnKey, returnParams, sessionEvents, sessionOf } from "../../../../../lib/foulad/gateway-runtime"

/**
 * GET|POST /sedra/payments/return/:session — where Tap, CrediMax and BENEFIT send the shopper back. Records what the
 * provider returned (charge id, result indicator, or BENEFIT's encrypted trandata; never card data) and sends the
 * shopper to the storefront, which then asks Sedra to confirm the payment server-side. Nothing here marks a payment
 * as paid. Idempotent: the same return arriving twice (reload, back button, provider retry) is recorded once.
 */
const MAX_RETURNS = 10

async function handle(req: MedusaRequest, res: MedusaResponse) {
  // TODO(clientIp): cf-connecting-ip is client-controlled (api.sedra.one is not behind Cloudflare), so this rate
  // limit can be sidestepped. Switch to the Core-wide clientIp() helper from the MCP workstream once it lands; do not
  // add a second helper here.
  const ip = String(req.headers["cf-connecting-ip"] ?? req.ip ?? "")
  if (!rateLimit(`pay-return:${ip}`, 60).allowed) return res.status(429).send("Too many requests")
  const session = await sessionOf(req.scope, String(req.params.session)).catch(() => null)
  const data: any = session?.data ?? {}
  if (!session || !data.account_id || !data.return_url) return res.status(404).send("Payment not found")
  const params = returnParams({ ...(req.query as any), ...((typeof req.body === "object" && req.body) || {}) })
  // A confirmed capture is final: later returns (ErrorText, another posted result) are not even recorded.
  const confirmed = ["captured", "partially_refunded", "refunded"].includes(data.gateway_status)
  if (!confirmed) try {
    const account = await accountById(req.scope, data.account_id)
    const earlier = await sessionEvents(req.scope, account.tenant_id, account.id, session.id, ["gateway_return"], MAX_RETURNS)
    if (Object.keys(params).length && earlier.length < MAX_RETURNS) await recordEventOnce(req.scope, account, "gateway_return", { session_id: session.id, params }, returnKey(params))
  } catch {}
  const to = new URL(data.return_url)
  to.searchParams.set("payment_session", session.id)
  res.setHeader("Cache-Control", "no-store")
  res.redirect(303, to.toString())
}

export const GET = handle
export const POST = handle
