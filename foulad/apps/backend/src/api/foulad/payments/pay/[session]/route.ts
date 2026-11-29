import crypto from "crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sessionOf } from "../../../../../lib/foulad/gateway-runtime"

/**
 * GET /sedra/payments/pay/:session — opens CrediMax's hosted payment page. The Mastercard Gateway needs its own
 * Checkout script, which Sedra storefronts never load, so this minimal page (on the API host) does only that.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const s = await sessionOf(req.scope, String(req.params.session)).catch(() => null)
  const d: any = s?.data ?? {}
  if (!s || d.gateway !== "credimax" || !d.session_id || !/^[a-z0-9-]+\.gateway\.mastercard\.com$/.test(d.gateway_host ?? "") || !/^[A-Za-z0-9_-]{8,100}$/.test(d.session_id)) {
    return res.status(404).send("Payment not found")
  }
  const nonce = crypto.randomBytes(16).toString("base64")
  const gw = `https://${d.gateway_host}`
  res.setHeader("Content-Security-Policy", `default-src 'none'; script-src ${gw} 'nonce-${nonce}'; connect-src ${gw}; frame-src ${gw}; img-src ${gw} data:; style-src 'unsafe-inline' ${gw}; form-action ${gw}; base-uri 'none'`)
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Secure payment</title>
<script src="${gw}/static/checkout/checkout.min.js"></script></head>
<body style="font:16px system-ui,sans-serif;text-align:center;padding:40px">Opening the secure payment page… / جارٍ فتح صفحة الدفع الآمنة…
<script nonce="${nonce}">Checkout.configure({ session: { id: ${JSON.stringify(d.session_id)} } }); Checkout.showPaymentPage();</script></body></html>`)
}
