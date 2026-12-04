import crypto from "node:crypto"

/**
 * Signed client for the private ERP gateway (sfoulad/sedra-erp gateway/sedra_erp_gateway.py; contract in
 * docs/contracts/erp-gateway.md, ADR 0021). Core talks to ERP only through this client, with a service identity
 * (key id + signing secret). The originating Sedra actor stays in Core's outbox row, never in a header.
 *
 * Environment (names only): SEDRA_ERP_GATEWAY_URL, SEDRA_ERP_KEY_ID, SEDRA_ERP_SIGNING_SECRET. Unset means not
 * configured: nothing is sent and outbox rows wait.
 *
 * Never logs or returns the secret, the signature or the request/response body (the event may hold a customer's
 * display name). Outcomes carry reason codes only.
 */

export const APPLY_EVENT_PATH = "/api/method/sedra_erp.api.apply_event"
export const PING_PATH = "/api/method/ping"
/** The gateway's business id rule (BUSINESS_RE). */
export const ERP_BUSINESS_ID_RE = /^[a-z0-9]{4,40}$/
/** The gateway's limits: body size and the timestamp window. */
export const ERP_MAX_BODY_BYTES = 256 * 1024
export const ERP_WINDOW_S = 120
export const ERP_MAX_NONCE_CHARS = 64
export const ERP_DEFAULT_TIMEOUT_MS = 15_000

export type ErpGatewayConfig = { url: string; keyId: string; secret: string; timeoutMs: number }

/** The gateway configuration from the environment, or null when any value is missing. */
export function erpGatewayConfig(env: Record<string, string | undefined> = process.env): ErpGatewayConfig | null {
  const url = String(env.SEDRA_ERP_GATEWAY_URL ?? "").trim().replace(/\/+$/, "")
  const keyId = String(env.SEDRA_ERP_KEY_ID ?? "").trim()
  const secret = String(env.SEDRA_ERP_SIGNING_SECRET ?? "")
  if (!url || !keyId || !secret) return null
  if (!/^https?:\/\//.test(url)) return null
  return { url, keyId, secret, timeoutMs: ERP_DEFAULT_TIMEOUT_MS }
}

const sha256Hex = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex")

/** Byte for byte the gateway's signing_string: "METHOD\nPATH\nBUSINESS\nTIMESTAMP\nNONCE\nsha256hex(body)". */
export function signingString(method: string, path: string, business: string, ts: string, nonce: string, body: Buffer): string {
  return [method, path, business, ts, nonce, sha256Hex(body)].join("\n")
}

/** Hex HMAC-SHA256(secret, signing string), the gateway's sign(). Secret and string are UTF-8 encoded. */
export function signRequest(secret: string, method: string, path: string, business: string, ts: string, nonce: string, body: Buffer): string {
  return crypto.createHmac("sha256", Buffer.from(secret, "utf8")).update(Buffer.from(signingString(method, path, business, ts, nonce, body), "utf8")).digest("hex")
}

/** A one-time nonce: 128 random bits, 32 hex characters (the gateway accepts at most 64). */
export const newNonce = () => crypto.randomBytes(16).toString("hex")

export function signedHeaders(cfg: Pick<ErpGatewayConfig, "keyId" | "secret">, method: string, path: string, business: string, body: Buffer, nowMs = Date.now(), nonce = newNonce()): Record<string, string> {
  const ts = String(Math.floor(nowMs / 1000))
  return {
    "X-Sedra-Key-Id": cfg.keyId,
    "X-Sedra-Timestamp": ts,
    "X-Sedra-Nonce": nonce,
    "X-Sedra-Business": business,
    "X-Sedra-Signature": signRequest(cfg.secret, method, path, business, ts, nonce, body),
  }
}

/**
 * What happened to one call. `applied` only on 2xx with an ERP document name. `not_provisioned` is the gateway's own
 * 403 (the business has no ERP site yet): the event waits, it is not a dead letter. Everything else is `retryable`
 * (network, timeout, 408, 429, 5xx, a 2xx without a document name) or `permanent` (any other 4xx or a request the
 * gateway would refuse anyway).
 */
export type ErpOutcome =
  | { kind: "applied"; document: string; status: number }
  | { kind: "not_provisioned"; reason: "erp_site_missing"; status: 403 }
  | { kind: "retryable"; reason: string; status: number | null }
  | { kind: "permanent"; reason: string; status: number | null }

/** A safe reason suffix: Frappe's exception class name (never its message). */
const excType = (body: any) => {
  const t = typeof body?.exc_type === "string" ? body.exc_type : ""
  return /^[A-Za-z0-9_.]{1,64}$/.test(t) ? `:${t}` : ""
}

/** Pure classification of a gateway answer (status and parsed JSON body, or null). */
export function classifyResponse(status: number, body: any): ErpOutcome {
  if (status >= 200 && status < 300) {
    const doc = typeof body?.message === "string" ? body.message.trim() : ""
    return doc && doc.length <= 140 ? { kind: "applied", document: doc, status } : { kind: "retryable", reason: "missing_document_name", status }
  }
  if (status === 408 || status === 425 || status === 429 || status >= 500) return { kind: "retryable", reason: `http_${status}`, status }
  // The gateway answers its own 403 with exactly {"error":"forbidden"}; ERPNext's PermissionError carries exc_type.
  if (status === 403 && body && body.error === "forbidden" && !body.exc_type) return { kind: "not_provisioned", reason: "erp_site_missing", status: 403 }
  return { kind: "permanent", reason: `http_${status}${excType(body)}`, status }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: Buffer; signal?: AbortSignal; redirect?: "manual" | "error" | "follow" }) => Promise<{ status: number; text(): Promise<string> }>

export type ErpSendOptions = { fetchImpl?: FetchLike; nowMs?: number; nonce?: string }

/** Sends one signed call. Never throws: every failure becomes an outcome with a reason code. */
export async function sendSigned(cfg: ErpGatewayConfig, method: "GET" | "POST", path: string, business: string, body: Buffer, opts: ErpSendOptions = {}): Promise<ErpOutcome> {
  if (!ERP_BUSINESS_ID_RE.test(business)) return { kind: "permanent", reason: "invalid_business_id", status: null }
  if (body.length > ERP_MAX_BODY_BYTES) return { kind: "permanent", reason: "body_too_large", status: null }
  const nonce = opts.nonce ?? newNonce()
  if (!nonce || nonce.length > ERP_MAX_NONCE_CHARS) return { kind: "permanent", reason: "invalid_nonce", status: null }
  const headers = { ...signedHeaders(cfg, method, path, business, body, opts.nowMs ?? Date.now(), nonce), "Content-Type": "application/json", Accept: "application/json" }
  const f = (opts.fetchImpl ?? (globalThis.fetch as any)) as FetchLike
  let res: { status: number; text(): Promise<string> }
  try {
    // Redirects are never followed: the signature binds this exact path and host.
    res = await f(cfg.url + path, { method, headers, ...(method === "GET" ? {} : { body }), signal: AbortSignal.timeout(cfg.timeoutMs), redirect: "manual" })
  } catch (e: any) {
    const name = String(e?.name ?? "")
    return { kind: "retryable", reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network", status: null }
  }
  let parsed: any = null
  try {
    parsed = JSON.parse(await res.text())
  } catch {
    parsed = null
  }
  return classifyResponse(res.status, parsed)
}

/**
 * The exact request body of POST /api/method/sedra_erp.api.apply_event: `{"company": ..., "ev": {...}}`, the two
 * arguments of the adapter's apply_event(company, ev). `company` is null until the ERP side reports the site's
 * company name (open question in docs/contracts/erp-gateway.md); `ev` carries `type`.
 */
export function applyEventBody(company: string | null, ev: Record<string, unknown>): Buffer {
  return Buffer.from(JSON.stringify({ company, ev }), "utf8")
}

export function applyEvent(cfg: ErpGatewayConfig, business: string, company: string | null, ev: Record<string, unknown>, opts: ErpSendOptions = {}) {
  return sendSigned(cfg, "POST", APPLY_EVENT_PATH, business, applyEventBody(company, ev), opts)
}
