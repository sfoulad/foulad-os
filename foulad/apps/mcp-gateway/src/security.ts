/**
 * Pure security helpers for the authorization pages (no Worker bindings, no imports), unit-tested in
 * test/security.test.mjs: client identity, browser session lifetime, cookies, request origin checks, page CSP,
 * session encryption at rest and the signed client-IP header for Sedra Core.
 */

/* ------------------------------------------------------------ client identity */

/**
 * Assistant platforms whose Client ID Metadata Documents are shown as verified, by EXACT host (no look-alikes, no
 * subdomains). Sedra Core keeps the same list (apps/backend/src/lib/foulad/ai-authorization.ts, VERIFIED_CIMD_HOSTS).
 */
export const VERIFIED_CIMD_HOSTS: Record<string, string> = { "claude.ai": "Claude", "claude.com": "Claude", "anthropic.com": "Claude", "chatgpt.com": "ChatGPT", "openai.com": "ChatGPT" }

/** The host of a Client ID Metadata Document client_id (https URL with a path, on a domain name), or null. */
export function cimdHost(clientId: string): string | null {
  let u: URL
  try { u = new URL(clientId) } catch { return null }
  if (u.protocol !== "https:" || u.username || u.password || u.hash || !/^https:\/\/[^/?#]+\//i.test(clientId)) return null
  const h = u.hostname.toLowerCase()
  if (!h.includes(".") || h.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.endsWith(".")) return null
  return h
}

const UNSAFE_NAME_CHARS = new RegExp("[\\p{Cc}\\p{Cf}\\u2028\\u2029]", "gu")
/** A self-declared client name without control, format or bidi-override characters (U+202E and friends). */
export function cleanClientName(name?: string | null): string | null {
  const s = String(name ?? "").normalize("NFKC").replace(UNSAFE_NAME_CHARS, "").replace(/\s+/g, " ").trim()
  return s ? s.slice(0, 80) : null
}

export type ClientIdentity = {
  name: string | null
  client_id: string
  /** Host of the CIMD URL when the library resolved the client through a metadata document. */
  metadata_host: string | null
  /** Set only for a CIMD client on an allowlisted host. */
  verified_domain: string | null
  verified_platform: string | null
  redirect_loopback: boolean
}

/**
 * What the consent page may claim about a client. `isCimd` must come from the OAuth library (it resolved the
 * client through its metadata document); a registered (DCR) client is never verified, whatever its redirect host.
 */
export function clientIdentity(o: { clientId: string; clientName?: string | null; isCimd: boolean; redirectIsLoopback?: boolean }): ClientIdentity {
  const host = o.isCimd ? cimdHost(o.clientId) : null
  const platform = host ? VERIFIED_CIMD_HOSTS[host] ?? null : null
  const name = cleanClientName(o.clientName && o.clientName !== o.clientId ? o.clientName : null)
  return { name, client_id: o.clientId, metadata_host: host, verified_domain: platform ? host : null, verified_platform: platform, redirect_loopback: !!o.redirectIsLoopback }
}

/* ------------------------------------------------------------ browser session */

export const SESSION_ABSOLUTE_S = 30 * 86400
export const SESSION_IDLE_S = 7 * 86400
export const ACCESS_CACHE_MS = 5 * 60_000

/** Seconds a gateway session may still live (7 days idle, 30 days absolute); 0 when over or without a start time. */
export function sessionTtl(s: { created_at?: number; seen_at?: number }, now = Date.now()) {
  if (!s.created_at) return 0
  const absolute = s.created_at + SESSION_ABSOLUTE_S * 1000 - now
  const idle = (s.seen_at ?? s.created_at) + SESSION_IDLE_S * 1000 - now
  return Math.max(0, Math.floor(Math.min(absolute, idle) / 1000))
}
/** Until when a Sedra access token may be reused from the session cache: at most 5 minutes. */
export const accessCacheUntil = (expiresIn: number, now = Date.now()) => now + Math.max(0, Math.min(ACCESS_CACHE_MS, (Number(expiresIn) - 60) * 1000))

/* ------------------------------------------------------------ cookies and requests */

export const isSecure = (publicUrl: string) => publicUrl.startsWith("https://")
export const sessionCookieName = (publicUrl: string) => (isSecure(publicUrl) ? "__Host-sedra_sid" : "sedra_sid")
export const sessionCookie = (publicUrl: string, sid: string, maxAge = SESSION_ABSOLUTE_S) =>
  `${sessionCookieName(publicUrl)}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure(publicUrl) ? "; Secure" : ""}`

/*
 * Google Identity Services (redirect mode) posts the credential to ONE fixed login_uri, which must exactly match an
 * authorized redirect URI registered with Google (no query string, no wildcards): <PUBLIC_URL>/authorize/google.
 * The authorization it belongs to travels in a short-lived cookie bound to this browser, set with the sign-in page.
 * Google's POST is a cross-site form post, so the cookie is SameSite=None; Secure (and __Host- on https).
 */
export const GOOGLE_STATE_TTL = 600
export const googleCookieName = (publicUrl: string) => (isSecure(publicUrl) ? "__Host-sedra_gstate" : "sedra_gstate")
export const googleStateCookie = (publicUrl: string, s: string, maxAge = GOOGLE_STATE_TTL) =>
  `${googleCookieName(publicUrl)}=${s}; Path=/; HttpOnly; Max-Age=${maxAge}${isSecure(publicUrl) ? "; SameSite=None; Secure" : "; SameSite=Lax"}`
export const googleLoginUri = (publicUrl: string) => `${publicUrl.replace(/\/$/, "")}/authorize/google`

export function readCookie(request: Request, name: string) {
  const m = (request.headers.get("cookie") ?? "").split(/;\s*/).find((p) => p.startsWith(`${name}=`))
  if (!m) return null
  try { return decodeURIComponent(m.slice(name.length + 1)) } catch { return null }
}

/**
 * Same-origin form posts only (login CSRF, session swap): a foreign Origin is refused, and so is a browser that
 * reports a cross-site request (Sec-Fetch-Site). Apple's form_post and Google's GIS post are cross-site by design
 * and are not checked here; they carry their own proofs (Apple nonce; Google g_csrf_token plus the state cookie).
 */
export function isSameOriginPost(request: Request, origin: string) {
  const o = request.headers.get("origin")
  if (o && o !== origin) return false
  const site = request.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "none") return false
  return true
}

/* ------------------------------------------------------------ content security policy */

export type PageScripts = "none" | "google" | "apple" | "google_apple" | "phone"
export const FIREBASE_VERSION = "10.14.1"
export const FIREBASE_SCRIPTS = [`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app-compat.js`, `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-auth-compat.js`]
const GOOGLE_GSI = "https://accounts.google.com/gsi/client"
const APPLE_JS = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js"

/** Exact script URLs per page (path-prefixes only where a provider loads further files, such as reCAPTCHA). */
export function csp(scripts: PageScripts, origin: string) {
  const google = scripts === "google" || scripts === "google_apple"
  const apple = scripts === "apple" || scripts === "google_apple"
  const phone = scripts === "phone"
  const src = [
    ...(google ? [GOOGLE_GSI] : []),
    ...(apple ? [APPLE_JS] : []),
    ...(phone ? [...FIREBASE_SCRIPTS, `${origin}/authorize/phone.js`, "https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/", "https://apis.google.com/js/api.js"] : []),
  ]
  const frames = [...(google ? ["https://accounts.google.com/gsi/"] : []), ...(phone ? ["https://www.google.com/recaptcha/", "https://recaptcha.google.com/recaptcha/", "https://*.firebaseapp.com/__/auth/"] : [])]
  const connect = [...(google ? ["https://accounts.google.com/gsi/"] : []), ...(phone ? ["https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com", "https://www.googleapis.com"] : [])]
  return [
    "default-src 'none'",
    "img-src https://media.sedra.one https://*.gstatic.com https://*.googleusercontent.com data:",
    `style-src 'unsafe-inline' https://fonts.bunny.net${google ? " https://accounts.google.com/gsi/style" : ""}`,
    "font-src https://fonts.bunny.net",
    src.length ? `script-src ${src.join(" ")}` : "script-src 'none'",
    frames.length ? `frame-src ${frames.join(" ")}` : "frame-src 'none'",
    `connect-src 'self'${connect.length ? ` ${connect.join(" ")}` : ""}`,
    "form-action 'self' https://appleid.apple.com",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; ")
}

/* ------------------------------------------------------------ crypto */

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

async function aesKey(secret: string) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`sedra-mcp-session:${secret}`))
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}
/** Encrypts a session record for KV (AES-GCM, key derived from a Worker secret). Plain JSON when no secret is set. */
export async function sealSession(value: unknown, secret?: string) {
  const json = JSON.stringify(value)
  if (!secret || secret.length < 32) return json
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), new TextEncoder().encode(json)))
  return `enc:v1:${b64u(iv)}:${b64u(ct)}`
}
/** Reads a sealed (or older plain) session record; null when it cannot be decrypted. */
export async function openSession<T>(raw: string, secret?: string): Promise<T | null> {
  try {
    if (!raw.startsWith("enc:v1:")) return JSON.parse(raw)
    if (!secret || secret.length < 32) return null
    const [, , iv, ct] = raw.split(":")
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64u(iv) }, await aesKey(secret), fromB64u(ct))
    return JSON.parse(new TextDecoder().decode(pt))
  } catch {
    return null
  }
}

/** Headers carrying the person's IP to Sedra Core, signed with MCP_GATEWAY_SHARED_SECRET (verified by Core's clientIp). */
export async function signedClientIpHeaders(ip: string | null, secret?: string, now = Date.now()): Promise<Record<string, string>> {
  if (!ip || !secret || secret.length < 32) return {}
  const ts = String(Math.floor(now / 1000))
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ip}.${ts}`)))
  return { "x-sedra-client-ip": ip, "x-sedra-client-ip-ts": ts, "x-sedra-client-ip-sig": b64u(sig) }
}
