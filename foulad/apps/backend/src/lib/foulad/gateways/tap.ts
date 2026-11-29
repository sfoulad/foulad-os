import crypto from "crypto"
import { type Gateway, GatewayError, fixed, http } from "./types"

/**
 * Tap Payments (https://developers.tap.company). Hosted payment page: POST /v2/charges with source src_all returns
 * transaction.url; the shopper pays there and returns with ?tap_id=chg_…; status comes from GET /v2/charges/{id}.
 * Webhooks are verified with the `hashstring` header (HMAC-SHA256 with the secret key over x_id… x_created).
 * Sandbox and live share the API host; sk_test_ / sk_live_ keys select the environment.
 * Status: implemented from the public documentation, pending verification with Tap test credentials.
 */
// Local stand-in only outside production: in production credentials always go to Tap.
const BASE = () => (process.env.NODE_ENV !== "production" && process.env.TAP_API_URL ? process.env.TAP_API_URL : "https://api.tap.company").replace(/\/$/, "")
const auth = (creds: Record<string, string>) => ({ authorization: `Bearer ${creds.secret_key}`, "content-type": "application/json", accept: "application/json" })
const MAP: Record<string, any> = { CAPTURED: "captured", AUTHORIZED: "authorized", INITIATED: "pending", IN_PROGRESS: "pending", ABANDONED: "canceled", CANCELLED: "canceled", FAILED: "failed", DECLINED: "failed", RESTRICTED: "failed", VOID: "canceled", TIMEDOUT: "failed", UNKNOWN: "failed" }

export const tap: Gateway = {
  id: "tap",
  async testConnection(creds) {
    const r = await http(`${BASE()}/v2/charges/list`, { method: "POST", headers: auth(creds), body: JSON.stringify({ limit: 1 }) })
    if (r.status === 401 || r.status === 403) return { ok: false, message: "Tap rejected the secret key" }
    return r.ok ? { ok: true } : { ok: false, message: `Tap answered HTTP ${r.status}` }
  },
  async createCheckout(creds, _mode, i) {
    const body = {
      amount: Number(fixed(i.amount, i.currency)), currency: i.currency.toUpperCase(), customer_initiated: true, threeDSecure: true, save_card: false,
      description: i.description?.slice(0, 200), metadata: { sedra_reference: i.reference, ...(i.metadata ?? {}) },
      reference: { transaction: i.reference, order: i.reference, idempotent: i.reference },
      customer: { first_name: i.customer?.first_name || "Customer", last_name: i.customer?.last_name, email: i.customer?.email, ...(i.customer?.phone ? { phone: { number: i.customer.phone.replace(/\D/g, "").slice(-8) } } : {}) },
      ...(creds.merchant_id ? { merchant: { id: creds.merchant_id } } : {}),
      source: { id: "src_all" }, redirect: { url: i.return_url }, ...(i.webhook_url ? { post: { url: i.webhook_url } } : {}),
    }
    const r = await http(`${BASE()}/v2/charges`, { method: "POST", headers: auth(creds), body: JSON.stringify(body) })
    if (!r.ok || !r.json?.id || !r.json?.transaction?.url) throw new GatewayError(r.json?.errors?.[0]?.description ?? `Tap answered HTTP ${r.status}`, "provider_error", r.status)
    return { provider_ref: r.json.id, redirect_url: r.json.transaction.url }
  },
  async fetchStatus(creds, _mode, providerRef) {
    const r = await http(`${BASE()}/v2/charges/${encodeURIComponent(providerRef)}`, { headers: auth(creds) })
    if (!r.ok || !r.json?.id) throw new GatewayError(`Tap answered HTTP ${r.status}`, "provider_error", r.status)
    const c = r.json
    const raw = String(c.status ?? "UNKNOWN").toUpperCase()
    const refunded = Number(c.refunds?.amount ?? 0) || (Array.isArray(c.refunds) ? c.refunds.reduce((s: number, x: any) => s + Number(x.amount ?? 0), 0) : 0)
    let status = MAP[raw] ?? "failed"
    if (status === "captured" && refunded > 0) status = refunded >= Number(c.amount) ? "refunded" : "partially_refunded"
    return { status, provider_ref: c.id, amount: Number(c.amount), captured: status === "captured" || status.endsWith("refunded") ? Number(c.amount) : 0, refunded, currency: String(c.currency ?? "").toLowerCase(), raw_status: raw, detail: { reference: c.reference?.transaction ?? null, gateway_reference: c.reference?.gateway ?? null, payment_reference: c.reference?.payment ?? null } }
  },
  async refund(creds, _mode, providerRef, amount, currency, ctx) {
    const r = await http(`${BASE()}/v2/refunds`, { method: "POST", headers: auth(creds), body: JSON.stringify({ charge_id: providerRef, amount: Number(fixed(amount, currency)), currency: currency.toUpperCase(), reason: "requested_by_customer", reference: { merchant: ctx.refund_reference, idempotent: ctx.refund_reference }, metadata: { sedra_reference: ctx.reference, note: ctx.note?.slice(0, 100) ?? "" } }) })
    if (!r.ok || !r.json?.id) throw new GatewayError(r.json?.errors?.[0]?.description ?? `Tap answered HTTP ${r.status}`, "provider_error", r.status)
    const raw = String(r.json.status ?? "").toUpperCase()
    return { refund_ref: r.json.id, status: raw === "REFUNDED" ? "refunded" : ["FAILED", "DECLINED", "CANCELLED"].includes(raw) ? "failed" : "pending", raw_status: raw }
  },
  verifyWebhook(creds, headers, body) {
    const given = String(headers["hashstring"] ?? "")
    if (!body?.id || !given || !creds.secret_key) return null
    const cur = String(body.currency ?? "")
    const s = `x_id${body.id}x_amount${fixed(Number(body.amount), cur)}x_currency${cur}x_gateway_reference${body.reference?.gateway ?? ""}x_payment_reference${body.reference?.payment ?? ""}x_status${body.status}x_created${body.transaction?.created ?? ""}`
    const want = crypto.createHmac("sha256", creds.secret_key).update(s).digest("hex")
    if (want.length !== given.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(given))) return null
    return { provider_ref: body.id, reference: body.reference?.transaction ?? body.metadata?.sedra_reference, status: MAP[String(body.status).toUpperCase()] ?? "failed", amount: Number(body.amount) }
  },
}
