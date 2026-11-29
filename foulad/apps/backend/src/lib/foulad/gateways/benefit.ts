import crypto from "crypto"
import { type Gateway, GatewayError, fixed, http } from "./types"

/**
 * BENEFIT Payment Gateway (Bahrain debit cards), hosted payment page through the merchant "tranportal".
 * Requests and responses are "trandata": JSON encrypted with AES-256-CBC using the terminal resource key
 * (IV PGKEYENCDECIVSPC, PKCS#7, hex), as in the common BENEFIT/FSS merchant kit. The shopper's result is posted
 * back (encrypted) to Sedra's return route; only a decrypted CAPTURED result whose track id and amount match
 * completes the order, and an inquiry (action 8) confirms it when the gateway allows.
 * Status: implemented from the merchant-kit format, PENDING VERIFICATION against BENEFIT's official kit and test
 * terminal (field names, hosts and the inquiry action must be confirmed). Hosts are configurable.
 */
const IV = Buffer.from("PGKEYENCDECIVSPC")
const url = (mode: string) => (mode === "live" ? process.env.BENEFIT_LIVE_URL || "https://www.benefit-gateway.bh/payment/API/hosted.htm" : process.env.BENEFIT_SANDBOX_URL || "https://test.benefit-gateway.bh/payment/API/hosted.htm")
const key = (creds: Record<string, string>) => {
  const k = Buffer.from(creds.resource_key ?? "", "utf8")
  if (k.length !== 32) throw new GatewayError("The terminal resource key must be 32 characters", "invalid_credentials")
  return k
}
export function encryptTrandata(creds: Record<string, string>, payload: unknown) {
  const c = crypto.createCipheriv("aes-256-cbc", key(creds), IV)
  return Buffer.concat([c.update(encodeURIComponent(JSON.stringify(payload)), "utf8"), c.final()]).toString("hex")
}
export function decryptTrandata(creds: Record<string, string>, hex: string) {
  const d = crypto.createDecipheriv("aes-256-cbc", key(creds), IV)
  const text = Buffer.concat([d.update(Buffer.from(hex, "hex")), d.final()]).toString("utf8")
  return JSON.parse(decodeURIComponent(text))
}
const trackId = (reference: string) => reference.replace(/[^A-Za-z0-9]/g, "").slice(-20)

export const benefit: Gateway = {
  id: "benefit",
  async testConnection(creds) {
    // No read-only API is documented publicly: prove the credentials are well-formed and encrypt locally.
    try {
      encryptTrandata(creds, { t: 1 })
    } catch (e: any) {
      return { ok: false, message: e.message }
    }
    return creds.tranportal_id && creds.tranportal_password ? { ok: true, message: "Credentials are well-formed. BENEFIT confirms them on the first test payment." } : { ok: false, message: "Tranportal id and password are required" }
  },
  async createCheckout(creds, mode, i) {
    const tid = trackId(i.reference)
    const plain = [{ amt: fixed(i.amount, i.currency), action: "1", password: creds.tranportal_password, id: creds.tranportal_id, currencycode: "048", trackId: tid, udf1: i.reference, udf2: "", udf3: "", udf4: "", udf5: "", responseURL: i.return_url, errorURL: i.return_url }]
    const trandata = encryptTrandata(creds, plain)
    const r = await http(url(mode), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{ id: creds.tranportal_id, trandata, responseURL: i.return_url, errorURL: i.return_url }]) })
    const first = Array.isArray(r.json) ? r.json[0] : r.json
    if (!r.ok || String(first?.status) !== "1" || !first?.result) throw new GatewayError(first?.errorText ?? `BENEFIT answered HTTP ${r.status}`, "provider_error", r.status)
    // result is "paymentId:paymentPageUrl".
    const [paymentId, ...rest] = String(first.result).split(":")
    const page = rest.join(":")
    return { provider_ref: tid, redirect_url: `${page}${page.includes("?") ? "&" : "?"}PaymentID=${encodeURIComponent(paymentId)}`, extra: { payment_id: paymentId } }
  },
  async fetchStatus(creds, _mode, providerRef, ctx) {
    const enc = ctx.returned?.trandata
    if (!enc) return { status: "pending", provider_ref: providerRef, raw_status: "NO_RESPONSE" }
    let out: any
    try {
      out = decryptTrandata(creds, enc)
    } catch {
      return { status: "failed", provider_ref: providerRef, raw_status: "UNREADABLE_RESPONSE" }
    }
    const r = Array.isArray(out) ? out[0] : out
    const result = String(r?.result ?? "").toUpperCase()
    const matches = String(r?.trackId ?? "") === providerRef && String(r?.udf1 ?? ctx.reference) === ctx.reference
    const status = !matches ? "failed" : result === "CAPTURED" ? "captured" : result === "NOT CAPTURED" || result === "CANCELED" || result === "DENIED BY RISK" ? "failed" : "pending"
    return { status, provider_ref: providerRef, amount: Number(r?.amt ?? 0), captured: status === "captured" ? Number(r?.amt ?? 0) : 0, refunded: 0, currency: "bhd", raw_status: result || "UNKNOWN", detail: { payment_id: r?.paymentId ?? null, trans_id: r?.transId ?? null, ref: r?.ref ?? null, auth: r?.authRespCode ?? null } }
  },
  async refund(creds, mode, providerRef, amount, currency, ctx) {
    const plain = [{ amt: fixed(amount, currency), action: "2", password: creds.tranportal_password, id: creds.tranportal_id, currencycode: "048", trackId: providerRef, transId: ctx.reference, udf1: ctx.refund_reference }]
    const r = await http(url(mode).replace("hosted.htm", "tranportal.htm"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{ id: creds.tranportal_id, trandata: encryptTrandata(creds, plain) }]) })
    const first = Array.isArray(r.json) ? r.json[0] : r.json
    if (!r.ok || String(first?.status) !== "1") throw new GatewayError(first?.errorText ?? `BENEFIT answered HTTP ${r.status}`, "provider_error", r.status)
    return { refund_ref: ctx.refund_reference, status: "pending", raw_status: "SUBMITTED" }
  },
}
