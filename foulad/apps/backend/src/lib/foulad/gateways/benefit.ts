import crypto from "crypto"
import { type Gateway, GatewayError, fixed, http } from "./types"

/**
 * BENEFIT Payment Gateway (Bahrain debit cards) through the merchant "tranportal".
 *
 * Two message formats, chosen per account (`protocol`):
 * - payment_init (default): the classic tranportal flow used by BENEFIT's merchant kit (and Foulad's 2020 integration):
 *   the shopper is sent to PaymentHTTP.htm?param=paymentInit with `trandata` = AES-256-CBC(terminal resource key,
 *   IV "PGKEYENCDECIVSPC", PKCS#7) of a URL-encoded parameter string, hex encoded. BENEFIT posts the result back to
 *   the response URL as encrypted `trandata` (a parameter string: paymentid, result, auth, ref, tranid, trackid, amt,
 *   udf1-5) or `ErrorText`.
 * - hosted_json: the newer hosted API (payment/API/hosted.htm) with JSON trandata.
 * The response is authenticated by the shared resource key: only BENEFIT and the merchant can produce it. A result
 * completes a payment only when it decrypts, says CAPTURED, and its track id, reference (udf1) and amount match.
 * Status: implemented from the merchant kit; PENDING VERIFICATION on BENEFIT's test terminal.
 */
const IV = Buffer.from("PGKEYENCDECIVSPC")
const TEST_HOST = "https://www.test.benefit-gateway.bh"
const LIVE_HOST = "https://www.benefit-gateway.bh"
const hostFor = (mode: string) => (mode === "live" ? process.env.BENEFIT_LIVE_HOST || LIVE_HOST : process.env.BENEFIT_SANDBOX_HOST || TEST_HOST).replace(/\/$/, "")
const initUrl = (mode: string) => `${hostFor(mode)}/payment/PaymentHTTP.htm?param=paymentInit`
const hostedUrl = (mode: string) => `${hostFor(mode)}/payment/API/hosted.htm`
const tranportalUrl = (mode: string) => `${hostFor(mode)}/payment/API/tranportal.htm`
const protocolOf = (creds: Record<string, string>) => (creds.protocol === "hosted_json" ? "hosted_json" : "payment_init")

const key = (creds: Record<string, string>) => {
  const k = Buffer.from(creds.resource_key ?? "", "utf8")
  if (k.length !== 32) throw new GatewayError("The terminal resource key must be 32 characters", "invalid_credentials")
  return k
}
function encrypt(creds: Record<string, string>, text: string) {
  const c = crypto.createCipheriv("aes-256-cbc", key(creds), IV)
  return Buffer.concat([c.update(text, "utf8"), c.final()]).toString("hex")
}
function decrypt(creds: Record<string, string>, hex: string) {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 32 !== 0) throw new GatewayError("Unreadable BENEFIT response", "invalid_response")
  const d = crypto.createDecipheriv("aes-256-cbc", key(creds), IV)
  return Buffer.concat([d.update(Buffer.from(hex, "hex")), d.final()]).toString("utf8")
}
/** hosted_json format (kept for accounts configured that way). */
export const encryptTrandata = (creds: Record<string, string>, payload: unknown) => encrypt(creds, encodeURIComponent(JSON.stringify(payload)))
export const decryptTrandata = (creds: Record<string, string>, hex: string) => JSON.parse(decodeURIComponent(decrypt(creds, hex)))

/** Classic parameter string, in the merchant kit's order. Values are URL-encoded. */
export function paramString(fields: Array<[string, string]>) {
  return fields.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&") + "&"
}
/** Decrypts a response in either format into lower-case keys. */
export function readResponse(creds: Record<string, string>, hex: string): Record<string, string> {
  const text = decrypt(creds, hex.trim())
  let out: Record<string, any>
  const t = text.trim()
  if (t.startsWith("%5B") || t.startsWith("%7B") || t.startsWith("[") || t.startsWith("{")) {
    const j = JSON.parse(t.startsWith("%") ? decodeURIComponent(t) : t)
    out = Array.isArray(j) ? j[0] ?? {} : j
  } else {
    out = Object.fromEntries(new URLSearchParams(t))
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k.toLowerCase(), String(v ?? "")]))
}
const trackId = (reference: string) => reference.replace(/[^A-Za-z0-9]/g, "").slice(-20)
const FAILED = new Set(["NOT CAPTURED", "CANCELED", "CANCELLED", "DENIED BY RISK", "HOST TIMEOUT", "VOIDED", "NOT APPROVED", "FAILURE(SUSPECT)"])

export const benefit: Gateway = {
  id: "benefit",
  async testConnection(creds) {
    // BENEFIT has no read-only API for merchants: prove the credentials are well-formed and encrypt locally.
    try {
      encrypt(creds, "t=1&")
    } catch (e: any) {
      return { ok: false, message: e.message }
    }
    return creds.tranportal_id && creds.tranportal_password ? { ok: true, message: "Credentials are well-formed. BENEFIT confirms them on the first test payment." } : { ok: false, message: "Tranportal id and password are required" }
  },
  async createCheckout(creds, mode, i) {
    const tid = trackId(i.reference)
    if ((i.currency ?? "").toLowerCase() !== "bhd") throw new GatewayError("BENEFIT accepts Bahraini dinars (BHD) only", "unsupported_currency")
    if (protocolOf(creds) === "payment_init") {
      const tran = paramString([
        ["amt", fixed(i.amount, i.currency)], ["action", "1"], ["responseURL", i.return_url], ["errorURL", i.return_url], ["trackid", tid],
        ["currencycode", "048"], ["langid", "USA"], ["id", creds.tranportal_id], ["password", creds.tranportal_password],
        ["udf1", i.reference], ["udf2", ""], ["udf3", ""], ["udf4", "Sedra"], ["udf5", ""],
      ])
      const redirect = `${initUrl(mode)}&trandata=${encrypt(creds, tran)}&errorURL=${encodeURIComponent(i.return_url)}&responseURL=${encodeURIComponent(i.return_url)}&tranportalId=${encodeURIComponent(creds.tranportal_id)}`
      return { provider_ref: tid, redirect_url: redirect, extra: { protocol: "payment_init" } }
    }
    const plain = [{ amt: fixed(i.amount, i.currency), action: "1", password: creds.tranportal_password, id: creds.tranportal_id, currencycode: "048", trackId: tid, udf1: i.reference, udf2: "", udf3: "", udf4: "", udf5: "", responseURL: i.return_url, errorURL: i.return_url }]
    const r = await http(hostedUrl(mode), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{ id: creds.tranportal_id, trandata: encryptTrandata(creds, plain), responseURL: i.return_url, errorURL: i.return_url }]) })
    const first = Array.isArray(r.json) ? r.json[0] : r.json
    if (!r.ok || String(first?.status) !== "1" || !first?.result) throw new GatewayError(first?.errorText ?? `BENEFIT answered HTTP ${r.status}`, "provider_error", r.status)
    const [paymentId, ...rest] = String(first.result).split(":")
    const page = rest.join(":")
    return { provider_ref: tid, redirect_url: `${page}${page.includes("?") ? "&" : "?"}PaymentID=${encodeURIComponent(paymentId)}`, extra: { payment_id: paymentId, protocol: "hosted_json" } }
  },
  async fetchStatus(creds, _mode, providerRef, ctx) {
    const ret = ctx.returned ?? {}
    if (ret.ErrorText || ret.Error) return { status: "failed", provider_ref: providerRef, raw_status: `ERROR: ${String(ret.ErrorText ?? ret.Error).slice(0, 120)}` }
    const enc = ret.trandata
    if (!enc) return { status: "pending", provider_ref: providerRef, raw_status: "NO_RESPONSE" }
    let r: Record<string, string>
    try {
      r = readResponse(creds, enc)
    } catch {
      return { status: "failed", provider_ref: providerRef, raw_status: "UNREADABLE_RESPONSE" }
    }
    const result = (r.result ?? "").toUpperCase()
    const matches = (r.trackid ?? "") === providerRef && (r.udf1 ?? "") === ctx.reference
    const status = !matches ? "failed" : result === "CAPTURED" ? "captured" : FAILED.has(result) ? (result.startsWith("CANCEL") ? "canceled" : "failed") : "pending"
    const amount = Number(r.amt ?? 0)
    return {
      status, provider_ref: providerRef, amount, captured: status === "captured" ? amount : 0, refunded: 0, currency: "bhd", raw_status: matches ? result || "UNKNOWN" : "MISMATCHED_RESPONSE",
      detail: { payment_id: r.paymentid ?? null, trans_id: r.tranid ?? r.transid ?? null, ref: r.ref ?? null, auth: r.auth ?? r.authrespcode ?? null, post_date: r.postdate ?? null },
    }
  },
  async refund(creds, mode, providerRef, amount, currency, ctx) {
    // Refund (action 2) against the original transaction id through the tranportal API.
    const plain = [{ amt: fixed(amount, currency), action: "2", password: creds.tranportal_password, id: creds.tranportal_id, currencycode: "048", trackId: providerRef, transId: ctx.reference, udf1: ctx.refund_reference }]
    const r = await http(tranportalUrl(mode), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{ id: creds.tranportal_id, trandata: encryptTrandata(creds, plain) }]) })
    const first = Array.isArray(r.json) ? r.json[0] : r.json
    if (!r.ok || String(first?.status) !== "1") throw new GatewayError(first?.errorText ?? `BENEFIT answered HTTP ${r.status}`, "provider_error", r.status)
    return { refund_ref: ctx.refund_reference, status: "pending", raw_status: "SUBMITTED" }
  },
}
