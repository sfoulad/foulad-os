import crypto from "crypto"
import dns from "dns/promises"
import net from "net"
import { FouladError } from "../errors"
import { open, seal } from "../secret-box"

/**
 * Outbound app webhooks, following the Standard Webhooks specification (https://www.standardwebhooks.com):
 *   webhook-id         stable per event (the receiver deduplicates on it; retries reuse it)
 *   webhook-timestamp  unix seconds of this attempt (receivers reject old timestamps: replay protection)
 *   webhook-signature  "v1,<base64 HMAC-SHA256(secret, id + "." + timestamp + "." + body)>"
 * Secrets are "whsec_<base64>" and are stored sealed with SEDRA_SECRETS_KEY (secret-box.ts).
 *
 * Delivery is an outbox: events are written as rows (foulad_app_delivery) and a scheduled job sends due rows with
 * exponential back-off. Nothing here runs third-party code; Sedra only sends HTTPS requests to the URL declared in
 * the app's reviewed manifest.
 */

export const RETRY_SCHEDULE_MS = [0, 60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000, 12 * 3600_000, 24 * 3600_000]
export const MAX_ATTEMPTS = RETRY_SCHEDULE_MS.length
/** After this many consecutive failed attempts the webhook is disabled and the installation reported as failing. */
export const DISABLE_AFTER_FAILURES = 25
export const DELIVERY_TIMEOUT_MS = 10_000
export const MAX_PAYLOAD_BYTES = 64 * 1024

export const newWebhookSecret = () => `whsec_${crypto.randomBytes(24).toString("base64")}`
export const sealWebhookSecret = (secret: string, tenantId: string, installationId: string) => seal({ secret }, webhookAad(tenantId, installationId))
export const openWebhookSecret = (box: string, keyId: string, tenantId: string, installationId: string) => open(box, keyId, webhookAad(tenantId, installationId)).secret
const webhookAad = (tenantId: string, installationId: string) => `sedra-app-webhook:${tenantId}:${installationId}`

export function signPayload(secret: string, id: string, timestampSec: number, body: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64")
  const sig = crypto.createHmac("sha256", key).update(`${id}.${timestampSec}.${body}`).digest("base64")
  return `v1,${sig}`
}

/** Receiver-side check (published for developers and used in tests). Tolerance in seconds (default 5 minutes). */
export function verifySignature(secret: string, headers: Record<string, string>, body: string, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  const id = headers["webhook-id"], ts = Number(headers["webhook-timestamp"]), sigs = String(headers["webhook-signature"] ?? "")
  if (!id || !Number.isFinite(ts) || Math.abs(nowSec - ts) > tolerance) return false
  const expected = Buffer.from(signPayload(secret, id, ts, body))
  return sigs.split(" ").some((s) => { const b = Buffer.from(s); return b.length === expected.length && crypto.timingSafeEqual(b, expected) })
}

export function nextAttemptAt(attemptsMade: number, now = Date.now()): Date | null {
  if (attemptsMade >= MAX_ATTEMPTS) return null
  const base = RETRY_SCHEDULE_MS[attemptsMade]
  const jitter = base ? Math.floor(base * 0.1 * Math.random()) : 0
  return new Date(now + base + jitter)
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  const x = ip.toLowerCase()
  return x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80") || (x.startsWith("::ffff:") && isPrivateIp(x.slice(7)))
}

/**
 * Destination check (SSRF): https only, standard port, no credentials, a public host name that resolves only to
 * public addresses. Tests pass `lookup`. Remaining limit (documented): the address is resolved again by fetch, so a
 * DNS answer that changes between the two lookups is not caught; Phase 2 pins the resolved address.
 */
export async function assertDeliverableUrl(raw: string, lookup: (h: string) => Promise<{ address: string }[]> = (h) => dns.lookup(h, { all: true })) {
  let u: URL
  try { u = new URL(raw) } catch { throw new FouladError("invalid_input", "Webhook URL is not valid", { reason: "url_not_allowed" }) }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) throw new FouladError("invalid_input", "Webhook URLs must be https on port 443 without credentials", { reason: "url_not_allowed" })
  const h = u.hostname.toLowerCase()
  if (net.isIP(h.replace(/^\[|\]$/g, "")) || !h.includes(".") || h.endsWith(".local") || h.endsWith(".internal") || h === "localhost" || h.endsWith(".localhost")) {
    throw new FouladError("invalid_input", "Webhook URLs must use a public host name", { reason: "url_not_allowed" })
  }
  const addrs: { address: string }[] = await lookup(h).catch(() => [])
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new FouladError("invalid_input", "Webhook host does not resolve to a public address", { reason: "url_not_allowed" })
  return u
}

export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; redirect: "manual"; signal: AbortSignal }) => Promise<{ status: number }>

/** One HTTP attempt. Never throws; returns the outcome to store. 2xx is success; redirects count as failures. */
export async function attemptDelivery(o: { url: string; secret: string; eventId: string; body: string; fetcher?: Fetcher; lookup?: (h: string) => Promise<{ address: string }[]>; now?: number }) {
  try {
    await assertDeliverableUrl(o.url, o.lookup)
    const ts = Math.floor((o.now ?? Date.now()) / 1000)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), DELIVERY_TIMEOUT_MS)
    try {
      const f: Fetcher = o.fetcher ?? ((url, init) => fetch(url, init as any))
      const r = await f(o.url, {
        method: "POST", redirect: "manual", signal: ctrl.signal, body: o.body,
        headers: { "content-type": "application/json", "user-agent": "Sedra-Webhooks/1", "webhook-id": o.eventId, "webhook-timestamp": String(ts), "webhook-signature": signPayload(o.secret, o.eventId, ts, o.body) },
      })
      return r.status >= 200 && r.status < 300 ? { ok: true as const, status: r.status } : { ok: false as const, status: r.status, error: `HTTP ${r.status}` }
    } finally { clearTimeout(timer) }
  } catch (e: any) {
    return { ok: false as const, status: null, error: e?.name === "AbortError" ? "timeout" : String(e?.message ?? e).slice(0, 300) }
  }
}

/** The JSON body of a delivery: Standard Webhooks shape { type, timestamp, data }. */
export function eventBody(event: string, eventId: string, tenant: { id: string; handle?: string | null }, installationId: string, data: Record<string, unknown>, at = new Date()) {
  const body = JSON.stringify({ type: event, id: eventId, timestamp: at.toISOString(), business: { id: tenant.id, handle: tenant.handle ?? null }, installation_id: installationId, data })
  if (Buffer.byteLength(body) > MAX_PAYLOAD_BYTES) throw new FouladError("invalid_input", "Event payload too large")
  return body
}
