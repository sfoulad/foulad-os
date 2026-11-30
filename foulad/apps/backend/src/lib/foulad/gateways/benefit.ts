import crypto from "crypto"
import { type Gateway, GatewayError, fixed, http, localStandIn } from "./types"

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
 *
 * SECURITY (QA security review, finding B1): the response trandata is NOT authenticated. It is AES-256-CBC with a
 * fixed, public IV and no MAC, and the shopper sees their own encrypted request in the redirect URL, so CBC
 * malleability lets a shopper forge a decryptable "result=CAPTURED" for their own session without the resource key.
 * Therefore nothing delivered through the browser (trandata, ErrorText) can complete, fail or refund a payment:
 * fetchStatus reports every browser-delivered result as "pending" with one and the same raw status, whether it
 * decrypts, matches, or not (no padding or matching oracle). A capture can only come from a server-to-server
 * confirmation (the tranportal inquiry, action 8 by track id / payment id), which is NOT implemented until it is
 * confirmed against BENEFIT's documentation and test terminal. Until then BENEFIT cannot complete orders and
 * refunds are refused (they need a server-confirmed transaction id).
 * Status: checkout request implemented from the merchant kit; confirmation PENDING (inquiry not implemented).
 */
const IV = Buffer.from("PGKEYENCDECIVSPC")
const TEST_HOST = "https://www.test.benefit-gateway.bh"
const LIVE_HOST = "https://www.benefit-gateway.bh"
// Host overrides are for local stand-ins only (loopback host, local development; see localStandIn). Production,
// and any override naming a real host (BENEFIT's live host included), always uses BENEFIT's own host for the mode:
// a sandbox account can only ever reach the test host or a local stand-in.
export const hostFor = (mode: string) =>
  mode === "live" ? localStandIn(process.env.BENEFIT_LIVE_HOST) ?? LIVE_HOST : localStandIn(process.env.BENEFIT_SANDBOX_HOST) ?? TEST_HOST
/** The one answer for any result delivered through the shopper's browser (see SECURITY above). */
export const BENEFIT_UNVERIFIED = "AWAITING_SERVER_CONFIRMATION"
const initUrl = (mode: string) => `${hostFor(mode)}/payment/PaymentHTTP.htm?param=paymentInit`
const hostedUrl = (mode: string) => `${hostFor(mode)}/payment/API/hosted.htm`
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
/** Decrypts a response in either format into lower-case keys. Decryption is NOT authentication: never decide a payment from it. */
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
  async createCheckout() {
    // QA re-review R2: a BENEFIT payment can never be confirmed yet (see SECURITY above), so a shopper who paid
    // would get no order. Checkout stays closed until the server-to-server inquiry is implemented and verified.
    throw new GatewayError("BENEFIT checkout is unavailable until server-side payment confirmation is implemented", BENEFIT_CHECKOUT_PENDING)
  },
  async fetchStatus(_creds, _mode, providerRef, ctx) {
    // Browser-delivered results (trandata, ErrorText) are unauthenticated: they are not decrypted or interpreted
    // here, and every one of them gets the same answer. Only a server-to-server inquiry may confirm a capture.
    const ret = ctx.returned ?? {}
    const delivered = !!(ret.trandata || ret.ErrorText || ret.Error)
    return { status: "pending", provider_ref: providerRef, raw_status: delivered ? BENEFIT_UNVERIFIED : "NO_RESPONSE", refunded: undefined }
  },
  async refund() {
    // B5: a refund needs the original transaction id confirmed server-to-server, which needs the inquiry.
    throw new GatewayError("BENEFIT refunds need a server-confirmed transaction (pending BENEFIT inquiry support)", "not_supported")
  },
}

/** Reason code while BENEFIT checkout is closed (no server-side confirmation yet). */
export const BENEFIT_CHECKOUT_PENDING = "benefit_server_confirmation_pending"

/**
 * The BENEFIT checkout request as the merchant kit defines it (classic payment_init, or hosted_json). NOT reachable
 * from checkout while BENEFIT_CHECKOUT_PENDING applies; kept for the inquiry work and for security tests.
 */
export const buildBenefitCheckout: Gateway["createCheckout"] = async (creds, mode, i) => {
  {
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
  }
}
