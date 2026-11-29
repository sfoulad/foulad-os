import crypto from "crypto"
import { type Gateway, GatewayError, fixed, http } from "./types"

/**
 * CrediMax (Mastercard Gateway, Hosted Checkout). INITIATE_CHECKOUT creates a session; the shopper is sent to a
 * small Sedra page that opens the gateway's hosted payment page (the gateway requires its Checkout script, which
 * Sedra storefronts never load). The gateway returns to interaction.returnUrl with ?resultIndicator; Sedra then
 * retrieves the order server-side (GET …/order/{id}) and only a CAPTURED order completes. Test merchants use the
 * same host with a TEST… merchant id. Webhooks carry X-Notification-Secret.
 * Status: implemented from the public documentation, pending verification with CrediMax test credentials.
 */
const VERSION = () => process.env.CREDIMAX_API_VERSION || "100"
// Only Mastercard Gateway hosts: the merchant-supplied host never sends credentials anywhere else.
const host = (creds: Record<string, string>) => {
  const h = (creds.gateway_host || "credimax.gateway.mastercard.com").toLowerCase()
  if (!/^[a-z0-9-]+\.gateway\.mastercard\.com$/.test(h)) throw new GatewayError("Gateway host must be a Mastercard Gateway host", "invalid_credentials")
  return h
}
// Tests may point at a local stand-in (never in production).
const root = (creds: Record<string, string>) => (process.env.NODE_ENV !== "production" && process.env.CREDIMAX_API_BASE ? process.env.CREDIMAX_API_BASE.replace(/\/$/, "") : `https://${host(creds)}`)
const base = (creds: Record<string, string>) => `${root(creds)}/api/rest/version/${VERSION()}/merchant/${encodeURIComponent(creds.merchant_id)}`
const auth = (creds: Record<string, string>) => ({ authorization: `Basic ${Buffer.from(`merchant.${creds.merchant_id}:${creds.api_password}`).toString("base64")}`, "content-type": "application/json" })
// The order id must be unique per payment attempt and at most 40 characters.
const orderId = (reference: string) => reference.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40)

export const credimax: Gateway = {
  id: "credimax",
  async testConnection(creds) {
    host(creds)
    // A harmless lookup of an order that does not exist: 401/403 means the credentials are wrong.
    const o = await http(`${base(creds)}/order/sedra-connection-check`, { headers: auth(creds) })
    if (o.status === 401 || o.status === 403) return { ok: false, message: "CrediMax rejected the merchant id or API password" }
    return o.status === 404 || o.status === 400 || o.ok ? { ok: true } : { ok: false, message: `CrediMax answered HTTP ${o.status}` }
  },
  async createCheckout(creds, _mode, i) {
    const id = orderId(i.reference)
    const body = {
      apiOperation: "INITIATE_CHECKOUT",
      interaction: { operation: "PURCHASE", returnUrl: i.return_url, merchant: { name: (i.merchant_name || "Sedra merchant").slice(0, 40) }, displayControl: { billingAddress: "HIDE", shipping: "HIDE" } },
      order: { id, amount: fixed(i.amount, i.currency), currency: i.currency.toUpperCase(), description: (i.description || `Order ${id}`).slice(0, 127) },
    }
    const r = await http(`${base(creds)}/session`, { method: "POST", headers: auth(creds), body: JSON.stringify(body) })
    if (!r.ok || !r.json?.session?.id) throw new GatewayError(r.json?.error?.explanation ?? `CrediMax answered HTTP ${r.status}`, "provider_error", r.status)
    return { provider_ref: id, redirect_url: "", extra: { session_id: r.json.session.id, success_indicator: r.json.successIndicator ?? null, gateway_host: host(creds) } }
  },
  async fetchStatus(creds, _mode, providerRef, ctx) {
    const r = await http(`${base(creds)}/order/${encodeURIComponent(providerRef)}`, { headers: auth(creds) })
    if (r.status === 404 || r.json?.error?.cause === "INVALID_REQUEST") return { status: "pending", provider_ref: providerRef, raw_status: "NOT_FOUND" }
    if (!r.ok) throw new GatewayError(r.json?.error?.explanation ?? `CrediMax answered HTTP ${r.status}`, "provider_error", r.status)
    const o = r.json
    const raw = String(o.status ?? "").toUpperCase()
    const captured = Number(o.totalCapturedAmount ?? 0)
    const refunded = Number(o.totalRefundedAmount ?? 0)
    let status: any = raw === "CAPTURED" || raw === "PARTIALLY_REFUNDED" || raw === "REFUNDED" ? "captured" : raw === "AUTHORIZED" ? "authorized" : ["FAILED", "DECLINED", "CANCELLED", "VOIDED", "EXPIRED"].includes(raw) ? (raw === "VOIDED" || raw === "CANCELLED" ? "canceled" : "failed") : "pending"
    // A returned resultIndicator must match the session's successIndicator (defence in depth; the status lookup is authoritative).
    const si = ctx.extra?.success_indicator, ri = ctx.returned?.resultIndicator
    if (si && ri && (si as string).length === ri.length && !crypto.timingSafeEqual(Buffer.from(String(si)), Buffer.from(ri)) && status === "captured") status = "failed"
    if (status === "captured" && refunded > 0) status = refunded >= captured ? "refunded" : "partially_refunded"
    return { status, provider_ref: providerRef, amount: Number(o.amount ?? 0), captured, refunded, currency: String(o.currency ?? "").toLowerCase(), raw_status: raw, detail: { result: o.result ?? null } }
  },
  async refund(creds, _mode, providerRef, amount, currency, ctx) {
    const txn = ctx.refund_reference.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40)
    const r = await http(`${base(creds)}/order/${encodeURIComponent(providerRef)}/transaction/${encodeURIComponent(txn)}`, { method: "PUT", headers: auth(creds), body: JSON.stringify({ apiOperation: "REFUND", transaction: { amount: fixed(amount, currency), currency: currency.toUpperCase() } }) })
    if (!r.ok) throw new GatewayError(r.json?.error?.explanation ?? `CrediMax answered HTTP ${r.status}`, "provider_error", r.status)
    const result = String(r.json?.result ?? "").toUpperCase()
    return { refund_ref: txn, status: result === "SUCCESS" ? "refunded" : result === "PENDING" ? "pending" : "failed", raw_status: result }
  },
  verifyWebhook(creds, headers, body) {
    const given = String(headers["x-notification-secret"] ?? "")
    const want = creds.webhook_secret ?? ""
    if (!given || !want || given.length !== want.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) return null
    const id = body?.order?.id
    if (!id) return null
    const raw = String(body?.order?.status ?? "").toUpperCase()
    return { provider_ref: id, status: raw === "CAPTURED" ? "captured" : raw === "AUTHORIZED" ? "authorized" : ["FAILED", "DECLINED"].includes(raw) ? "failed" : "pending", amount: Number(body?.order?.amount ?? 0) }
  },
}
