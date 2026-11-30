import { FouladApi, isFouladToken } from "./foulad-api"
import { claimAuthorization, releaseAuthorization } from "./claim"
import type { Env } from "./index"
import {
  accessCacheUntil, appleServicesId, browserOpened, clientIdentity, csp, FIREBASE_SCRIPTS, googleLoginUri, googleWebClientId, isSameOriginPost, loginStateCookie,
  loginStates, openSession, readCookie, referrerPolicy, sealSession, sessionCookie, sessionCookieName, sessionsAllowed, sessionTtl, signedCimdHeaders, signedClientIpHeaders, unverifiedIdTokenNonce,
  type ClientIdentity, type PageScripts,
} from "./security"

/**
 * Sedra MCP authorization: OAuth 2.1 (PKCE, dynamic client registration and tokens are handled by
 * @cloudflare/workers-oauth-provider) with Sedra login and consent.
 *
 * 1. /authorize parses and validates the client's request (redirect URI must match its registration).
 * 2. The person signs in with their existing Sedra account (email code, Google, Apple, phone when enabled), or is
 *    already signed in on this gateway (opaque session id cookie; the Sedra refresh token stays server-side in KV,
 *    encrypted when SESSION_ENCRYPTION_KEY is set, and rotates on use).
 * 3. Consent: business, requesting assistant, access level and permissions; approve or deny.
 * 4. Approve: Sedra Core creates the AI connection (owner only, audited, revocable in the Sedra app) and returns its
 *    credential, which goes straight into the encrypted OAuth grant. The assistant receives an OAuth access token.
 * Alternatives kept: the one-time connect code from the Sedra app, and a Sedra API credential (developers).
 *
 * Every form post carries the authorization's CSRF token and must be same-origin, except Apple's form_post (nonce)
 * and Google's GIS post (g_csrf_token, state cookie and ID-token nonce).
 */

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const STATE_TTL = 1200
/** Device name of the Sedra session (fixed: never the client's self-declared name). */
const DEVICE_NAME = "Sedra MCP authorization"

type Opts = { scripts?: PageScripts; status?: number; headers?: Record<string, string> | Headers }
function securityHeaders(env: Env, scripts: PageScripts) {
  return { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": csp(scripts, origin(env)), "x-frame-options": "DENY", "referrer-policy": referrerPolicy(scripts), "x-content-type-options": "nosniff" }
}

/** Sedra page in the Midad design family (Figtree, black and white, centred card). */
function page(env: Env, title: string, body: string, o: Opts = {}) {
  const headers = new Headers(securityHeaders(env, o.scripts ?? "none"))
  new Headers(o.headers ?? {}).forEach((v, k) => headers.append(k, v))
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png"><link rel="preconnect" href="https://fonts.bunny.net">
<link rel="stylesheet" href="https://fonts.bunny.net/css?family=figtree:400,500,600,700|tajawal:400,500,700&display=swap">
<style>
:root{--slate-50:#f8fafc;--slate-200:#e2e8f0;--slate-300:#cbd5e1;--slate-400:#94a3b8;--slate-500:#64748b;--slate-700:#334155;--slate-900:#0f172a;--ink:#000;--err:#dc2626;color-scheme:light}
*{box-sizing:border-box}body{margin:0;background:var(--slate-50);color:var(--slate-900);font-family:Figtree,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;line-height:1.5}
.shell{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:1.5rem 0}@media (min-width:640px){.shell{justify-content:center;padding:0 0 1.5rem}}
.brand{display:flex;align-items:center;gap:.625rem;color:var(--slate-900);text-decoration:none;font-weight:600;font-size:1.25rem;letter-spacing:-.025em}.brand img{width:36px;height:auto}
.card{width:100%;margin-top:1.5rem;padding:1.5rem;background:#fff;border-top:1px solid var(--slate-200);border-bottom:1px solid var(--slate-200);box-shadow:0 1px 2px 0 rgb(0 0 0/.05)}
@media (min-width:640px){.card{max-width:30rem;border:1px solid var(--slate-200);border-radius:.75rem}}
h1{font-weight:600;font-size:1.125rem;line-height:1.75rem;margin:0}h2{font-size:.9375rem;font-weight:600;margin:1.25rem 0 .25rem}p{margin:.5rem 0 0;font-size:.9375rem;color:var(--slate-700)}.kv{font-size:.8125rem;color:var(--slate-500);word-break:break-all}
.id{margin-top:.75rem;padding:.6rem .75rem;border:1px solid var(--slate-200);border-radius:.5rem;font-size:.875rem;color:var(--slate-900);overflow-wrap:break-word}.id.unverified{border-style:dashed}.id .host{overflow-wrap:anywhere;color:var(--slate-500)}.id .sub{display:block;margin-top:.25rem;font-size:.75rem;color:var(--slate-500)}.id .badge{display:inline-block;padding:0 .4rem;border-radius:999px;background:var(--slate-900);color:#fff;font-size:.7rem;font-weight:600;vertical-align:1px}code{overflow-wrap:anywhere}
label{display:block;margin-top:1rem;font-weight:500;font-size:.875rem;color:var(--slate-700)}
input[type=text],input[type=email],input[type=password],input[type=tel],select{display:block;width:100%;margin-top:.25rem;padding:.55rem .75rem;font:inherit;font-size:.875rem;color:var(--slate-900);border:1px solid var(--slate-300);border-radius:.5rem;background:#fff}
input:focus,select:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
.opt{display:flex;gap:.6rem;align-items:flex-start;margin-top:.5rem;padding:.6rem .75rem;border:1px solid var(--slate-200);border-radius:.5rem;font-weight:400}.opt input{margin-top:.25rem}.opt small{display:block;color:var(--slate-500)}
.opt.disabled{opacity:.55}
button{margin-top:1.25rem;width:100%;min-height:44px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:inherit;font-weight:600;cursor:pointer}button:hover{background:#2a2a2a}
button.ghost{background:#fff;color:var(--ink);border:1px solid var(--slate-300)}button.ghost:hover{background:var(--slate-50)}
button.link{all:unset;cursor:pointer;color:var(--slate-700);text-decoration:underline;font-size:.8125rem}
.row{display:flex;gap:.75rem}.row button{flex:1}
.sep{display:flex;align-items:center;gap:.75rem;margin:1.25rem 0 0;color:var(--slate-400);font-size:.75rem}.sep:before,.sep:after{content:"";flex:1;border-top:1px solid var(--slate-200)}
.who{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.75rem;font-size:.8125rem;color:var(--slate-500)}.who form{margin:0}
ul.plain{margin:.5rem 0 0;padding-left:1.1rem;font-size:.8125rem;color:var(--slate-500)}
.err{color:var(--err);font-weight:600}code{font-size:.75rem}.foot{margin-top:1.5rem;font-size:.75rem;color:var(--slate-400)}.foot a{color:inherit;text-decoration:none}.foot a+a{margin-inline-start:1rem}
#appleid-signin{height:44px;margin-top:.75rem;cursor:pointer}.g_id_signin{margin-top:1rem}
</style></head><body><div class="shell"><a class="brand" href="https://sedra.one/"><img src="https://media.sedra.one/media/brand/sedra-icon-transparent-512.png" alt="" width="36" height="37">Sedra</a>
<div class="card">${body}</div><p class="foot"><a href="https://sedra.one/privacy">Privacy</a><a href="https://sedra.one/terms">Terms</a><a href="https://sedra.one/support">Support</a></p></div></body></html>`,
    { status: o.status ?? 200, headers }
  )
}

/* ---------------------------------------------------------------- helpers */

/** Redirect URI policy for every client (DCR and CIMD). Returns a reason, or null when acceptable. */
export function redirectProblem(uri: string): string | null {
  let u: URL
  try { u = new URL(uri) } catch { return "The assistant's redirect address is not valid." }
  if (u.username || u.password || u.hash) return "The assistant's redirect address must not contain credentials or a fragment."
  if (u.protocol === "https:") return null
  if (u.protocol === "http:") return ["127.0.0.1", "[::1]", "localhost"].includes(u.hostname) ? null : "The assistant's redirect address must use https."
  // Private-use URI scheme of a native app (reverse domain, RFC 8252 7.1), for example com.example.app:/callback.
  if (/^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/i.test(u.protocol) && !/^(javascript|data|vbscript|file|blob|about|chrome|mailto):$/i.test(u.protocol)) return null
  return "The assistant's redirect address uses an unsupported scheme."
}

const origin = (env: Env) => new URL(env.PUBLIC_URL).origin
const api = (env: Env) => env.FOULAD_API_URL.replace(/\/$/, "")
/** Calls Sedra Core. The person's IP travels only in the signed header (MCP_GATEWAY_SHARED_SECRET), never unsigned. */
async function core(env: Env, request: Request, path: string, init: { method?: string; body?: unknown; token?: string; cimd?: string | null; headers?: Record<string, string> } = {}) {
  const ipHeaders = await signedClientIpHeaders(request.headers.get("cf-connecting-ip"), env.MCP_GATEWAY_SHARED_SECRET)
  // Signed attestation that the library resolved this client through its metadata document (Core trusts no other).
  const cimdHeaders = await signedCimdHeaders(init.cimd ?? null, env.MCP_GATEWAY_SHARED_SECRET)
  const r = await fetch(`${api(env)}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    // ADR 0015: consent is evaluated in Merchant View (real memberships only; Core enforces it as well).
    headers: { "content-type": "application/json", "user-agent": "sedra-mcp-gateway/0.5", ...ipHeaders, ...cimdHeaders, ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(path.startsWith("/sedra/app/ai/") ? { "x-sedra-context": "merchant" } : {}), ...(init.headers ?? {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const j: any = await r.json().catch(() => null)
  return { ok: r.ok, status: r.status, json: j }
}
const errText = (j: any, fallback: string) => j?.error?.message ?? fallback
/**
 * The phone page script (served from /authorize/phone.js, allowed by the page's CSP): before the form is posted it
 * fills two reCAPTCHA Enterprise tokens (action sendVerificationCode for Firebase, sedra_phone_start for Core's own
 * assessment; a token can be assessed only once) and an App Check token. No Firebase Auth.
 */
export const PHONE_JS = `(function(){var d=document.getElementById("phone-app").dataset;firebase.initializeApp({apiKey:d.apiKey,appId:d.appId,projectId:d.projectId});var ac=firebase.appCheck();ac.activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(d.appCheckKey),true);var f=document.getElementById("pf"),e=document.getElementById("perr");
f.addEventListener("submit",function(ev){if(f.dataset.ready==="1")return;ev.preventDefault();e.textContent="";grecaptcha.enterprise.ready(function(){Promise.all([grecaptcha.enterprise.execute(d.siteKey,{action:"sendVerificationCode"}),grecaptcha.enterprise.execute(d.siteKey,{action:"sedra_phone_start"}),ac.getToken(false)]).then(function(r){f.elements.recaptcha_token.value=r[0];f.elements.assessment_token.value=r[1];f.elements.app_check.value=r[2].token;f.dataset.ready="1";f.submit()}).catch(function(){e.textContent="Could not prepare the check. Reload the page and try again."})})})})();`
const rand = (n = 24) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }
async function sha256hex(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type AuthzState = { oauthReq: any; client: ClientIdentity; csrf: string; sid?: string; user_id?: string | null; apple_nonce?: string; google_nonce?: string }
async function getState(env: Env, s: string | null): Promise<AuthzState | null> {
  if (!s || !/^[A-Za-z0-9_-]{20,64}$/.test(s)) return null
  const raw = await env.OAUTH_KV.get(`authz:${s}`)
  return raw ? JSON.parse(raw) : null
}
const putState = (env: Env, s: string, st: AuthzState) => env.OAUTH_KV.put(`authz:${s}`, JSON.stringify(st), { expirationTtl: STATE_TTL })
/** The client_id to attest to Core as resolved through its metadata document (CIMD), or null for a registered client. */
const cimdOf = (st: Pick<AuthzState, "client">) => (st.client.metadata_host ? st.client.client_id : null)

/** Gateway-side limit for sign-in code requests: per person's IP and per authorization (AUTH_RATE_LIMITER). */
async function signInAllowed(env: Env, request: Request, s: string) {
  if (!env.AUTH_RATE_LIMITER) return true
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown"
  const [a, b] = await Promise.all([env.AUTH_RATE_LIMITER.limit({ key: `email:ip:${ip}` }), env.AUTH_RATE_LIMITER.limit({ key: `email:s:${s}` })])
  return a.success && b.success
}

/* ---------------------------------------------------------------- session */

/*
 * Gateway browser session. The cookie holds only an opaque id; the Sedra refresh token stays in KV (AES-GCM sealed
 * with SESSION_ENCRYPTION_KEY when set) and rotates on use. Lifetime: 7 days idle, 30 days absolute. A cached Sedra
 * access token is reused for at most 5 minutes; refresh is single-flight per session (short KV lock), so parallel
 * requests do not present a rotated refresh token (which Core treats as reuse and revokes). Before rendering consent
 * and before approving, the session is re-validated with Sedra Core (/sedra/app/me): a sign-out, "sign out
 * everywhere", phone change, account deletion or a different person ends it at once.
 */
type Session = { refresh: string; access?: string; access_exp?: number; user_id?: string | null; created_at?: number; seen_at?: number }
type Live = { sid: string; access: string; user_id: string | null; me?: any }
const sessKey = (sid: string) => `sess:${sid}`
async function loadSession(env: Env, sid: string) {
  const raw = await env.OAUTH_KV.get(sessKey(sid))
  return raw ? openSession<Session>(raw, env.SESSION_ENCRYPTION_KEY) : null
}
async function putSession(env: Env, sid: string, s: Session) {
  // KV refuses expirations under 60 s; a session that close to its end is simply ended.
  const ttl = sessionTtl(s)
  if (ttl < 60) return env.OAUTH_KV.delete(sessKey(sid))
  return env.OAUTH_KV.put(sessKey(sid), await sealSession(s, env.SESSION_ENCRYPTION_KEY), { expirationTtl: ttl })
}
async function createSession(env: Env, request: Request, tokens: { access_token: string; refresh_token: string; expires_in: number }) {
  const sid = rand(32)
  const me = await core(env, request, "/sedra/app/me", { token: tokens.access_token }).catch(() => null)
  const now = Date.now()
  await putSession(env, sid, { refresh: tokens.refresh_token, access: tokens.access_token, access_exp: accessCacheUntil(tokens.expires_in, now), user_id: me?.json?.user?.id ?? null, created_at: now, seen_at: now })
  return sid
}
/** Ends the gateway session and revokes the Sedra session behind it (POST /sedra/app/auth/logout). */
async function endSession(env: Env, request: Request, sid: string, s?: Session | null) {
  let access = s?.access && s.access_exp && s.access_exp > Date.now() ? s.access : undefined
  if (!access && s?.refresh) {
    const r = await core(env, request, "/sedra/app/auth/refresh", { body: { refresh_token: s.refresh } }).catch(() => null)
    access = r?.ok ? r.json?.access_token : undefined
  }
  if (access) await core(env, request, "/sedra/app/auth/logout", { method: "POST", body: {}, token: access }).catch(() => null)
  await env.OAUTH_KV.delete(sessKey(sid))
}
/** Single-flight refresh: one request refreshes; the others wait for its result instead of reusing the old token. */
async function refreshed(env: Env, request: Request, sid: string, s: Session): Promise<Session | null | "unavailable"> {
  const lock = `sesslock:${sid}`
  if (await env.OAUTH_KV.get(lock)) {
    for (let i = 0; i < 8; i++) {
      await sleep(400)
      const again = await loadSession(env, sid)
      if (!again) return null
      if (again.access && again.access_exp && again.access_exp > Date.now()) return again
    }
    return "unavailable"
  }
  await env.OAUTH_KV.put(lock, "1", { expirationTtl: 60 })
  try {
    const r = await core(env, request, "/sedra/app/auth/refresh", { body: { refresh_token: s.refresh } }).catch(() => null)
    if (!r || r.status >= 500) return "unavailable"
    if (!r.ok || !r.json?.access_token) { await env.OAUTH_KV.delete(sessKey(sid)); return null }
    const next = { ...s, refresh: r.json.refresh_token, access: r.json.access_token, access_exp: accessCacheUntil(r.json.expires_in) }
    await putSession(env, sid, next)
    return next
  } finally {
    await env.OAUTH_KV.delete(lock)
  }
}
/**
 * The browser's live session with a usable Sedra access token, or null. With validate, Sedra Core confirms the
 * session and identity now. "unavailable" when Core cannot be reached.
 */
async function sessionToken(env: Env, request: Request, o: { validate?: boolean } = {}): Promise<Live | null | "unavailable"> {
  if (!sessionsAllowed(env.PUBLIC_URL, env.SESSION_ENCRYPTION_KEY)) return null
  const sid = readCookie(request, sessionCookieName(env.PUBLIC_URL))
  if (!sid || !/^[A-Za-z0-9_-]{30,64}$/.test(sid)) return null
  let s = await loadSession(env, sid)
  if (!s) { await env.OAUTH_KV.delete(sessKey(sid)); return null }
  // Over the idle or absolute limit (sessions from before this tracking have no created_at): sign in again.
  if (sessionTtl(s) <= 0) { await endSession(env, request, sid, s); return null }
  if (!s.access || !s.access_exp || s.access_exp <= Date.now()) {
    const r = await refreshed(env, request, sid, s)
    if (r === null || r === "unavailable") return r
    s = r
  }
  let me: any
  if (o.validate) {
    const r = await core(env, request, "/sedra/app/me", { token: s.access }).catch(() => null)
    if (!r || r.status >= 500) return "unavailable"
    const id = r.json?.user?.id
    if (!r.ok || !id || (s.user_id && id !== s.user_id)) { await endSession(env, request, sid, r.ok ? s : null); return null }
    me = r.json
    s.user_id = id
  }
  s.seen_at = Date.now()
  await putSession(env, sid, s)
  return { sid, access: s.access!, user_id: s.user_id ?? null, me }
}
/**
 * After a successful Google or Apple sign-in, the authorization's provider nonces are used up: the Google lookup
 * (gnonce:<commitment>) is deleted and both nonces are cleared, so a still-valid token from that sign-in cannot be
 * posted again, and "Not you?" gets fresh nonces on the next sign-in page.
 */
async function burnProviderNonces(env: Env, s: string, st: AuthzState) {
  if (st.google_nonce) await env.OAUTH_KV.delete(`gnonce:${await sha256hex(st.google_nonce)}`)
  if (!st.google_nonce && !st.apple_nonce) return
  delete st.google_nonce; delete st.apple_nonce
  await putState(env, s, st)
}
async function signedIn(env: Env, request: Request, s: string, tokens: any) {
  if (!sessionsAllowed(env.PUBLIC_URL, env.SESSION_ENCRYPTION_KEY)) {
    // Never keep plaintext Sedra tokens: end the Sedra session that was just created.
    await core(env, request, "/sedra/app/auth/logout", { method: "POST", body: {}, token: tokens.access_token }).catch(() => null)
    return notConfigured(env)
  }
  const sid = await createSession(env, request, tokens)
  const headers = new Headers({ location: `/authorize/consent?s=${encodeURIComponent(s)}`, "cache-control": "no-store" })
  headers.append("set-cookie", sessionCookie(env.PUBLIC_URL, sid))
  // The provider binding for this authorization is used up; other tabs keep theirs.
  const rest = loginStates(request, env.PUBLIC_URL).filter((x) => x !== s)
  headers.append("set-cookie", rest.length ? loginStateCookie(env.PUBLIC_URL, rest.slice(1), rest[0]) : loginStateCookie(env.PUBLIC_URL, [], null))
  return new Response(null, { status: 303, headers })
}
/** Production without SESSION_ENCRYPTION_KEY: sign-in is refused rather than storing plaintext tokens. */
const notConfigured = (env: Env) => page(env, "Sedra", `<h1>Sign-in is not available right now</h1><p>This Sedra service is not fully configured. Try again later, or use a connect code from the Sedra app.</p>`, { status: 503 })

function denyRedirect(oauthReq: any, error = "access_denied", description = "The person declined the request") {
  const u = new URL(oauthReq.redirectUri)
  u.searchParams.set("error", error)
  u.searchParams.set("error_description", description)
  if (oauthReq.state) u.searchParams.set("state", oauthReq.state)
  if (oauthReq.issuer) u.searchParams.set("iss", oauthReq.issuer)
  return Response.redirect(u.toString(), 302)
}
const expired = (env: Env) => page(env, "Expired", `<h1>Request expired</h1><p>Start the connection again from your AI assistant.</p>`, { status: 400 })
const blocked = (env: Env) => page(env, "Blocked", `<h1>Request blocked</h1><p>Start the connection again from your AI assistant.</p>`, { status: 403 })
const unavailable = (env: Env) => page(env, "Sedra", `<h1>Sedra is temporarily unavailable</h1><p>Try again in a moment.</p>`, { status: 503 })
const csrfField = (st: AuthzState) => `<input type="hidden" name="csrf" value="${esc(st.csrf)}">`

/**
 * Who is asking. The primary line is what can be checked: the verified CIMD domain, the CIMD host, or the redirect
 * host. A self-declared name is never the heading and is labelled as provided by the app. No client logos or links.
 */
export function clientHeader(st: Pick<AuthzState, "oauthReq" | "client">) {
  let host = ""
  try { host = new URL(st.oauthReq.redirectUri).host || st.oauthReq.redirectUri } catch {}
  const c = st.client
  const name = c.name ? `<p class="kv">Name provided by the app: <strong>${esc(c.name)}</strong></p>` : ""
  const primary = c.verified_domain
    ? `<p class="id"><span class="badge">Verified</span> <strong>${esc(c.verified_platform ?? c.verified_domain)}</strong> <span class="host">${esc(c.verified_domain)}</span><span class="sub">Checked against the app's published client metadata and return address</span></p>`
    : c.metadata_host
      ? `<p class="id unverified">Unverified app published at <span class="host">${esc(c.metadata_host)}</span><span class="sub">Client ID Metadata Document</span></p>`
      : `<p class="id unverified">Unverified app: name provided by the app itself. It returns to <strong>${esc(host)}</strong></p>`
  const loopback = c.redirect_loopback ? `<p class="kv">This returns to an app on this computer. Continue only if you started the connection yourself.</p>` : ""
  return `<p>An app wants to connect to your Sedra business.</p>${primary}${name}<p class="kv">Returns to: <code>${esc(host)}</code></p>${loopback}`
}

/* ---------------------------------------------------------------- pages */

async function loginPage(env: Env, request: Request, s: string, st: AuthzState, message?: string, status = 200) {
  const prov = await core(env, request, "/sedra/app/auth/providers").catch(() => null)
  const p = prov?.json ?? {}
  // A button appears only for a well-formed public id (fail closed on a typo or a placeholder) AND when Core
  // verifies that provider (its GOOGLE_AUDIENCES / APPLE_AUDIENCES must also list the id: see mcp-authorization.md).
  const googleId = googleWebClientId(env.GOOGLE_WEB_CLIENT_ID), appleId = appleServicesId(env.APPLE_SERVICES_ID)
  const google = !!googleId && (p.providers ?? []).some((x: any) => x.id === "google")
  const apple = !!appleId && (p.providers ?? []).some((x: any) => x.id === "apple")
  const phone = !!p.phone?.available
  const email = p.email?.available !== false
  const anyLogin = google || apple || email || phone
  let changed = false
  if (apple && !st.apple_nonce) { st.apple_nonce = rand(24); changed = true }
  if (google && !st.google_nonce) {
    st.google_nonce = rand(24); changed = true
    // Google's post carries only the ID token: its nonce (the commitment, SHA-256 hex of the raw nonce) leads back to
    // this authorization. The raw nonce stays in the state and only goes to Core.
    await env.OAUTH_KV.put(`gnonce:${await sha256hex(st.google_nonce)}`, s, { expirationTtl: STATE_TTL })
  }
  if (changed) await putState(env, s, st)
  // Both providers receive only the commitment SHA-256(raw) (lowercase hex); Core receives the raw nonce and checks
  // token.nonce == SHA-256(raw). A leaked token's readable nonce claim is therefore useless at Core.
  const appleNonce = apple ? await sha256hex(st.apple_nonce!) : ""
  const googleNonce = google ? await sha256hex(st.google_nonce!) : ""
  const head = `${google ? `<script src="https://accounts.google.com/gsi/client" async></script>` : ""}${apple ? `<meta name="appleid-signin-client-id" content="${esc(appleId)}"><meta name="appleid-signin-scope" content="name email"><meta name="appleid-signin-redirect-uri" content="${esc(origin(env))}/authorize/apple"><meta name="appleid-signin-state" content="${esc(s)}"><meta name="appleid-signin-nonce" content="${esc(appleNonce)}"><meta name="appleid-signin-use-popup" content="false"><script src="https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js" async></script>` : ""}`
  const scripts: PageScripts = google && apple ? "google_apple" : google ? "google" : apple ? "apple" : "none"
  return page(env, "Sign in to Sedra", `${head}<h1>${anyLogin ? "Sign in to connect" : "Connect an AI assistant"}</h1>${clientHeader(st)}
${message ? `<p class="err">${esc(message)}</p>` : ""}
${google ? `<div id="g_id_onload" data-client_id="${esc(googleId)}" data-ux_mode="redirect" data-login_uri="${esc(googleLoginUri(env.PUBLIC_URL))}" data-nonce="${esc(googleNonce)}" data-auto_prompt="false"></div><div class="g_id_signin" data-type="standard" data-size="large" data-width="320" data-text="continue_with"></div>` : ""}
${apple ? `<div id="appleid-signin" data-color="black" data-border="false" data-type="continue" data-height="44"></div>` : ""}
${email ? `${google || apple ? `<div class="sep">or with email</div>` : ""}
<form method="post" action="/authorize/email/start" autocomplete="on"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}
<label for="e">Email</label><input id="e" type="email" name="email" required maxlength="254" autocomplete="email">
<button type="submit">Send a sign-in code</button></form>` : ""}
${phone ? `<p class="kv" style="margin-top:1rem"><a href="/authorize/phone?s=${esc(s)}">Sign in with your mobile number</a></p>` : ""}
${anyLogin ? "" : `<p>In the Sedra app, open <strong>AI &amp; Integrations</strong>, choose <strong>Connect an AI assistant</strong> and enter the code it shows.</p>`}
<details style="margin-top:1.25rem"${anyLogin ? "" : " open"}><summary class="kv">Have a connect code from the Sedra app?</summary>
<form method="post" action="/authorize/code" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}
<label for="c">Connect code</label><input id="c" type="text" name="code" required placeholder="SDR-XXXX-XXXX" spellcheck="false" autocapitalize="characters" maxlength="20" pattern="[A-Za-z0-9-]{8,20}">
<button type="submit">Connect with code</button></form>
<details style="margin-top:.75rem"><summary class="kv">Developers: use a Sedra API credential</summary>
<form method="post" action="/authorize/code" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}
<label for="t">Sedra API credential</label><input id="t" type="password" name="token" placeholder="sdr_ai_..." spellcheck="false">
<button type="submit">Authorize</button></form></details></details>
<div class="sep">or</div><form method="post" action="/authorize/consent"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}<input type="hidden" name="decision" value="deny"><button class="ghost" type="submit">Cancel and return to the assistant</button></form>`,
    // Binds provider sign-in (Google, Apple) for this authorization to this browser.
    // The provider binding is NOT added here: this page is also reachable by naming an existing state
    // (/authorize/resume, /authorize/consent). Only the request that created the authorization binds it.
    { scripts, status })
}

async function consentPage(env: Env, request: Request, s: string, st: AuthzState, sess: Live, message?: string) {
  const q = new URLSearchParams({ client_name: st.client.name ?? "", client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri })
  const opt = await core(env, request, `/sedra/app/ai/authorization-options?${q}`, { token: sess.access, cimd: cimdOf(st) })
  if (opt.status === 401) { await endSession(env, request, sess.sid); return loginPage(env, request, s, st, "Sign in again to continue.") }
  if (opt.status >= 500) return unavailable(env)
  if (!opt.ok) return page(env, "Sedra", `<h1>Cannot continue</h1><p class="err">${esc(errText(opt.json, "Sedra could not load your businesses."))}</p>`, { status: 400 })
  const o = opt.json
  const me = sess.me ?? {}
  const name = me.user?.name || me.user?.email || "your Sedra account"
  const usable = o.businesses.filter((b: any) => b.can_authorize)
  const access = o.access_levels as any[]
  const assistantScopes = access.find((a) => a.key === "assistant")?.scopes ?? []
  const readScopes = new Set((access.find((a) => a.key === "read_only")?.scopes ?? []).map((x: any) => x.scope))
  const reasonText: Record<string, string> = { owner_only: "Only the owner can connect an assistant", business_suspended: "Business not active", phone_verification_required: "Verify your mobile number in the Sedra app first" }
  const mine = (b: any) => (b.existing_connections ?? []).filter((x: any) => x.authorized_by_me)
  const body = `<h1>Allow access?</h1>${clientHeader(st)}
<div class="who"><span>Signed in as <strong>${esc(name)}</strong></span><form method="post" action="/authorize/signout"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}<button class="link" type="submit">Not you?</button></form></div>
${message ? `<p class="err">${esc(message)}</p>` : ""}
${!o.businesses.length ? `<p class="err">This account has no business yet.</p><p>Create your business in the Sedra app, then connect again.</p>` : `
<form method="post" action="/authorize/consent"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}
<h2>Business</h2>
${o.businesses.map((b: any) => `<label class="opt${b.can_authorize ? "" : " disabled"}"><input type="radio" name="tenant" value="${esc(b.tenant_id)}" ${b.can_authorize ? "" : "disabled"} ${b.can_authorize && b.tenant_id === usable[0]?.tenant_id ? "checked" : ""} required><span>${esc(b.name)}${b.is_test_business ? " (test)" : ""}<small>${b.can_authorize ? `Your role: ${esc(b.role)}` : esc(reasonText[b.reason] ?? b.reason)}${mine(b).length ? ` · you connected this same app ${mine(b).length}×` : ""}</small></span></label>`).join("")}
${usable.some((b: any) => mine(b).length) ? `<label class="opt"><input type="checkbox" name="replace" value="1"><span>Also disconnect my earlier connection of this same app<small>Same app means the same client ID and return address. Leave unticked to keep it.</small></span></label>` : ""}
<h2>Access</h2>
${access.map((a: any) => `<label class="opt"><input type="radio" name="access" value="${esc(a.key)}" ${a.default ? "checked" : ""} required><span>${esc(a.label.en)}</span></label>`).join("")}
<h2>Permissions</h2><p class="kv">Untick anything you do not want to allow. Read-only access uses only the reading permissions.</p>
${assistantScopes.map((x: any) => `<label class="opt"><input type="checkbox" name="scope" value="${esc(x.scope)}" checked><span>${esc(x.en)}<small>${esc(x.scope)}${readScopes.has(x.scope) ? "" : " · assistant access only"}</small></span></label>`).join("")}
<h2>Always yours to decide</h2><ul class="plain">${o.human_only.map((h: any) => `<li>${esc(h.en)}</li>`).join("")}</ul>
<label for="d">Connection expires after</label><select id="d" name="days"><option value="30">30 days</option><option value="90" selected>90 days</option><option value="180">180 days</option><option value="365">1 year</option></select>
<div class="row"><button class="ghost" type="submit" name="decision" value="deny" formnovalidate>Deny</button><button type="submit" name="decision" value="approve" ${usable.length ? "" : "disabled"}>Allow</button></div>
<p class="kv">You can change permissions or disconnect at any time in the Sedra app (AI &amp; Integrations).</p></form>`}`
  return page(env, "Allow access", body)
}

/* ---------------------------------------------------------------- handler */

export const authorizeHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const form = request.method === "POST" ? await request.formData().catch(() => null) : null
    const f = (k: string) => String(form?.get(k) ?? "").trim()

    if (url.pathname === "/health") return Response.json({ service: "sedra-mcp", ok: true })

    if (url.pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
      return page(env, "Sedra MCP gateway", `<h1>Sedra MCP gateway</h1>
<p>Remote MCP endpoint for authorized AI assistants (bring your own AI).</p>
<p class="kv">Endpoint: <code>${esc(url.origin)}</code> (Streamable HTTP)<br><code>${esc(url.origin)}/mcp</code> remains supported for existing connections.<br>Auth: OAuth 2.1 with PKCE, Client ID Metadata Documents and dynamic client registration. Sign in with your Sedra account and choose the business and permissions (or use a one-time connect code from the Sedra app). Developers can send a Sedra API credential as a Bearer token.</p>
<p>Guide: <a href="https://developers.sedra.one/ai/claude/">Connect Claude to Sedra</a></p>`)
    }

    // Every form post is same-origin, except the identity providers' own cross-site posts (checked below by them).
    const providerPost = url.pathname === "/authorize/apple" || url.pathname === "/authorize/google"
    if (request.method === "POST" && !providerPost && !isSameOriginPost(request, url.origin)) return blocked(env)
    // Production without SESSION_ENCRYPTION_KEY: no sign-in at all (fail closed), before anything reaches Core.
    const signInPost = request.method === "POST" && (providerPost || url.pathname.startsWith("/authorize/email/") || url.pathname.startsWith("/authorize/phone"))
    if (signInPost && !sessionsAllowed(env.PUBLIC_URL, env.SESSION_ENCRYPTION_KEY)) return notConfigured(env)
    /** The authorization a same-origin form belongs to, with its CSRF token checked. */
    const formState = async (key = "s") => {
      const s = f(key); const st = await getState(env, s)
      if (!st || !f("csrf") || f("csrf") !== st.csrf) return null
      return { s, st }
    }

    // 1. OAuth authorization request (validated by the OAuth provider: client, redirect URI, PKCE, scope, resource).
    if (url.pathname === "/authorize" && request.method === "GET") {
      let oauthReq
      try {
        oauthReq = await env.OAUTH_PROVIDER.parseAuthRequest(request)
      } catch (e: any) {
        return page(env, "Authorization error", `<h1>Invalid request</h1><p class="err">${esc(e?.description ?? e?.message ?? "Invalid authorization request")}</p>`, { status: 400 })
      }
      // Strict redirect policy (on top of exact matching against the client's registered URIs): https, http only on
      // loopback for native apps (RFC 8252), or a private-use app scheme. Anything else is refused without redirecting.
      const bad = redirectProblem(oauthReq.redirectUri)
      if (bad) return page(env, "Authorization error", `<h1>Unsupported redirect</h1><p class="err">${esc(bad)}</p>`, { status: 400 })
      // The library says whether this is a CIMD client (it fetched the client's metadata document); a registered
      // client's name is self-declared.
      const d = await env.OAUTH_PROVIDER.describeConsent(oauthReq).catch(() => null)
      const s = rand(24)
      const st: AuthzState = {
        oauthReq, csrf: rand(24),
        client: clientIdentity({ clientId: oauthReq.clientId, clientName: d?.clientName, isCimd: !!d?.clientDomain, redirectIsLoopback: !!d?.redirectIsLoopback, redirectUri: oauthReq.redirectUri }),
      }
      await putState(env, s, st)
      const sess = await sessionToken(env, request)
      if (sess === "unavailable") return unavailable(env)
      // Bind provider sign-in (Apple, Google) for THIS new authorization to this browser. This is the only place a
      // state joins the binding: the state id was just generated here, so no other party can have chosen it.
      const bind = loginStateCookie(env.PUBLIC_URL, loginStates(request, env.PUBLIC_URL), s)
      const res = sess
        ? new Response(null, { status: 302, headers: { location: `${url.origin}/authorize/consent?s=${encodeURIComponent(s)}`, "cache-control": "no-store" } })
        : await loginPage(env, request, s, st)
      res.headers.append("set-cookie", bind)
      return res
    }

    // 2a. Email code sign-in (CSRF-bound; limited per IP and per authorization).
    if (url.pathname === "/authorize/email/start" && request.method === "POST") {
      const fs = await formState(); if (!fs) return expired(env)
      const { s, st } = fs
      if (!(await signInAllowed(env, request, s))) return loginPage(env, request, s, st, "Too many attempts. Wait a minute and try again.", 429)
      const email = f("email").toLowerCase()
      const r = await core(env, request, "/sedra/app/auth/email/start", { body: { email } })
      if (!r.ok) return loginPage(env, request, s, st, errText(r.json, "Could not send a code to this email."))
      return page(env, "Enter your code", `<h1>Check your email</h1>${clientHeader(st)}<p>We sent a 6-digit code to <strong>${esc(email)}</strong>. It is valid for 10 minutes.</p>
<form method="post" action="/authorize/email/verify" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}<input type="hidden" name="email" value="${esc(email)}">
<label for="code">Code</label><input id="code" type="text" name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code">
<button type="submit">Sign in</button></form>`)
    }
    if (url.pathname === "/authorize/email/verify" && request.method === "POST") {
      const fs = await formState(); if (!fs) return expired(env)
      const { s, st } = fs
      if (!(await signInAllowed(env, request, s))) return loginPage(env, request, s, st, "Too many attempts. Wait a minute and try again.", 429)
      const r = await core(env, request, "/sedra/app/auth/email/verify", { body: { email: f("email"), code: f("code"), device_name: DEVICE_NAME } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "That code did not work. Ask for a new one."))
      return signedIn(env, request, s, r.json)
    }

    // 2b. Google (GIS redirect mode). login_uri is the fixed registered URL. The ID token's nonce (SHA-256 of the
    // authorization's raw nonce) names the authorization; Core verifies the token against the RAW nonce, which only
    // this gateway holds (the token alone is not enough at Core). That authorization must be one this browser opened
    // (login-binding cookie), and g_csrf_token double-submit is checked.
    if (url.pathname === "/authorize/google" && request.method === "POST") {
      if (url.search) return blocked(env)
      if (!googleWebClientId(env.GOOGLE_WEB_CLIENT_ID)) return expired(env)
      const nonce = unverifiedIdTokenNonce(f("credential"))
      const s = nonce ? await env.OAUTH_KV.get(`gnonce:${nonce}`) : null
      if (!browserOpened(request, env.PUBLIC_URL, s)) return expired(env)
      const st = await getState(env, s)
      if (!st || !st.google_nonce || (await sha256hex(st.google_nonce)) !== nonce) return expired(env)
      const csrfBody = f("g_csrf_token"), csrfCookie = readCookie(request, "g_csrf_token")
      if (!csrfBody || csrfBody !== csrfCookie) return loginPage(env, request, s!, st, "Google sign-in could not be verified. Try again.")
      const r = await core(env, request, "/sedra/app/auth/google", { body: { id_token: f("credential"), nonce: st.google_nonce, device_name: DEVICE_NAME } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s!, st, errText(r.json, "Google sign-in failed."))
      await burnProviderNonces(env, s!, st)
      return signedIn(env, request, s!, r.json)
    }

    // 2c. Sign in with Apple (form_post with id_token; nonce bound to this authorization). The posted state must be
    // an authorization this browser opened (login-binding cookie): a token replayed into another browser is refused.
    if (url.pathname === "/authorize/apple" && request.method === "POST") {
      const s = f("state")
      if (!appleServicesId(env.APPLE_SERVICES_ID)) return expired(env)
      if (!browserOpened(request, env.PUBLIC_URL, s)) return expired(env)
      const st = await getState(env, s)
      if (!st || !st.apple_nonce) return expired(env)
      // The person cancelled at Apple (or Apple reported an error): nothing to verify, Core is not called.
      if (f("error") || !f("id_token")) return loginPage(env, request, s, st, f("error") === "user_cancelled_authorize" ? "Apple sign-in was cancelled." : "Apple sign-in did not complete. Try again.")
      let fullName: string | undefined
      try { const u = JSON.parse(f("user") || "null"); fullName = [u?.name?.firstName, u?.name?.lastName].filter(Boolean).join(" ") || undefined } catch {}
      const r = await core(env, request, "/sedra/app/auth/apple", { body: { identity_token: f("id_token"), nonce: st.apple_nonce, full_name: fullName, device_name: DEVICE_NAME } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "Apple sign-in failed."))
      await burnProviderNonces(env, s, st)
      return signedIn(env, request, s, r.json)
    }

    // 2d. Phone, only when Sedra enables merchant phone sign-in. ADR 0018: Core sends the SMS (same flow, limits and
    // global budget as every Sedra SMS); this page only collects a reCAPTCHA Enterprise token pair and an App Check
    // token (no Firebase Auth), and the code is checked by Core.
    if (url.pathname === "/authorize/phone" && request.method === "GET") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired(env)
      // Public reCAPTCHA Enterprise and App Check values from Core's merchant phone config (no Firebase Auth config).
      const cfg = (await core(env, request, "/sedra/app/auth/phone/config").catch(() => null))?.json
      const ac = cfg?.app_check?.web
      const web = cfg && cfg.status !== "off" && ac && cfg.recaptcha?.site_key
        ? { api_key: ac.api_key, app_id: ac.app_id, project_id: ac.project_id, app_check_site_key: ac.site_key, recaptcha_site_key: cfg.recaptcha.site_key }
        : null
      if (!web) return loginPage(env, request, s!, st, "Phone sign-in is not available yet.")
      return page(env, "Sign in with your mobile", `<h1>Sign in with your mobile number</h1>${clientHeader(st)}
<div id="phone-app" data-api-key="${esc(web.api_key)}" data-app-id="${esc(web.app_id)}" data-project-id="${esc(web.project_id)}" data-app-check-key="${esc(web.app_check_site_key)}" data-site-key="${esc(web.recaptcha_site_key)}"></div>
<form id="pf" method="post" action="/authorize/phone/start"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}
<input type="hidden" name="recaptcha_token"><input type="hidden" name="assessment_token"><input type="hidden" name="app_check">
<label for="pn">Mobile number</label><input id="pn" name="phone" type="tel" autocomplete="tel" placeholder="+973 3XXX XXXX" required>
<button type="submit">Send code</button><p id="perr" class="err"></p></form>
${FIREBASE_SCRIPTS.map((src) => `<script src="${src}" crossorigin="anonymous"></script>`).join("")}<script src="https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(web.recaptcha_site_key)}"></script><script src="/authorize/phone.js"></script>`, { scripts: "phone" })
    }
    if (url.pathname === "/authorize/phone.js") {
      return new Response(PHONE_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
    }
    if (url.pathname === "/authorize/phone/start" && request.method === "POST") {
      const fs = await formState(); if (!fs) return expired(env)
      const { s, st } = fs
      const appCheck = f("app_check").slice(0, 4000)
      const r = await core(env, request, "/sedra/app/auth/phone/start", {
        body: { phone: f("phone").slice(0, 32), recaptcha: { token: f("recaptcha_token").slice(0, 4000), assessment_token: f("assessment_token").slice(0, 4000) || undefined, version: "enterprise", client: "web" } },
        headers: appCheck ? { "x-firebase-appcheck": appCheck } : {},
      })
      if (!r.ok || !r.json?.verification_id) return loginPage(env, request, s, st, errText(r.json, "The code could not be sent."))
      return page(env, "Enter your code", `<h1>Enter the code</h1>${clientHeader(st)}<p>We sent a 6-digit code to <strong dir="ltr">${esc(r.json.phone_masked ?? "")}</strong>.</p>
<form method="post" action="/authorize/phone"><input type="hidden" name="s" value="${esc(s)}">${csrfField(st)}<input type="hidden" name="verification_id" value="${esc(r.json.verification_id)}"><input type="hidden" name="app_check" value="${esc(appCheck)}">
<label for="pc">Code</label><input id="pc" name="code" type="text" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="one-time-code" required>
<button type="submit">Sign in</button></form>`)
    }
    if (url.pathname === "/authorize/phone" && request.method === "POST") {
      const fs = await formState(); if (!fs) return expired(env)
      const { s, st } = fs
      const appCheck = f("app_check").slice(0, 4000)
      const r = await core(env, request, "/sedra/app/auth/phone/verify", { body: { verification_id: f("verification_id").slice(0, 64), code: f("code").slice(0, 10), device_name: DEVICE_NAME }, headers: appCheck ? { "x-firebase-appcheck": appCheck } : {} })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "Phone sign-in failed."))
      return signedIn(env, request, s, r.json)
    }

    // 3. Consent (signed-in session required; CSRF token bound to the authorization, the session and the person).
    if (url.pathname === "/authorize/consent" && request.method === "GET") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired(env)
      // Validated with Sedra Core now: revoked sessions, deleted accounts and identity changes end here.
      const sess = await sessionToken(env, request, { validate: true })
      if (sess === "unavailable") return unavailable(env)
      if (!sess) return loginPage(env, request, s!, st)
      if (st.sid !== sess.sid || st.user_id !== sess.user_id) { st.sid = sess.sid; st.user_id = sess.user_id; await putState(env, s!, st) }
      return consentPage(env, request, s!, st, sess)
    }
    if (url.pathname === "/authorize/consent" && request.method === "POST") {
      const fs = await formState(); if (!fs) return expired(env)
      const { s, st } = fs
      if (f("decision") === "deny") {
        await env.OAUTH_KV.delete(`authz:${s}`)
        return denyRedirect(st.oauthReq)
      }
      // Re-validated with Sedra Core before approving; must be the same session and person that saw the page.
      const sess = await sessionToken(env, request, { validate: true })
      if (sess === "unavailable") return unavailable(env)
      if (!sess || st.sid !== sess.sid || !st.user_id || st.user_id !== sess.user_id) return loginPage(env, request, s, st, "Sign in again to continue.")
      // Claim the authorization atomically before Core creates anything: a double submit gets nothing.
      if (!(await claimAuthorization(env.AUTHZ_CLAIM, s))) return expired(env)
      await env.OAUTH_KV.delete(`authz:${s}`)
      const tenant = f("tenant")
      const scopes = (form?.getAll("scope") ?? []).map(String)
      const r = await core(env, request, "/sedra/app/ai/authorizations", {
        cimd: cimdOf(st),
        token: sess.access,
        body: {
          tenant, access: f("access") === "assistant" ? "assistant" : "read_only",
          scopes: scopes.length ? scopes : undefined, intersect_scopes: true,
          expires_in_days: Math.min(365, Math.max(1, Number(f("days")) || 90)),
          client: { name: st.client.name ?? undefined, client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri },
          ...(f("replace") === "1" ? { replace_connection_id: await replaceTarget(env, request, sess.access, st, tenant) } : {}),
        },
      }).catch(() => null)
      if (!r?.ok || !r.json?.token) {
        // Nothing was created: give the authorization back so the person can correct and retry.
        await putState(env, s, st)
        await releaseAuthorization(env.AUTHZ_CLAIM, s)
        if (r?.status === 401) { await endSession(env, request, sess.sid); return loginPage(env, request, s, st, "Sign in again to continue.") }
        if (!r || r.status >= 500) return unavailable(env)
        return consentPage(env, request, s, st, sess, errText(r.json, "Sedra did not accept this authorization."))
      }
      const conn = r.json.connection
      const done = await complete(env, st, r.json.token, `${st.client.name ?? "AI assistant"} · ${conn.tenant.name}`)
      if (done.ok) return done.response
      // Core approved but the OAuth grant could not be completed: disconnect the new connection again.
      await core(env, request, `/sedra/app/businesses/${encodeURIComponent(conn.tenant.id)}/ai/connections/${encodeURIComponent(conn.id)}/revoke`, { method: "POST", body: {}, token: sess.access }).catch(() => null)
      return done.response
    }

    // Sign out: a same-origin POST with the authorization's CSRF token. Revokes the Sedra session too.
    if (url.pathname === "/authorize/signout") {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } })
      const fs = await formState(); if (!fs) return expired(env)
      const sid = readCookie(request, sessionCookieName(env.PUBLIC_URL))
      if (sid && /^[A-Za-z0-9_-]{30,64}$/.test(sid)) await endSession(env, request, sid, await loadSession(env, sid))
      const headers = new Headers({ location: `/authorize/resume?s=${encodeURIComponent(fs.s)}`, "cache-control": "no-store" })
      headers.append("set-cookie", sessionCookie(env.PUBLIC_URL, "", 0))
      // "Not you?" continues the same authorization with another account: re-bind provider sign-in, but only when
      // this browser's own session was the one consenting to it (same-origin post, CSRF token, matching session).
      if (sid && fs.st.sid === sid) headers.append("set-cookie", loginStateCookie(env.PUBLIC_URL, loginStates(request, env.PUBLIC_URL), fs.s))
      return new Response(null, { status: 303, headers })
    }
    if (url.pathname === "/authorize/resume") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired(env)
      return loginPage(env, request, s!, st)
    }

    // Alternative: one-time connect code (from the Sedra app) or a developer credential.
    // POST /authorize with state_id is the earlier form of the same request (kept; it now needs the CSRF token too).
    if ((url.pathname === "/authorize/code" || url.pathname === "/authorize") && request.method === "POST") {
      const fs = (await formState("s")) ?? (await formState("state_id")); if (!fs) return expired(env)
      const { s, st } = fs
      const code = f("code"), token = f("token")
      if (!code && !isFouladToken(token)) return loginPage(env, request, s, st, "Enter the connect code from the Sedra app.")
      // Claim the authorization first (atomically): a code or credential completes it at most once.
      if (!(await claimAuthorization(env.AUTHZ_CLAIM, s))) return expired(env)
      await env.OAUTH_KV.delete(`authz:${s}`)
      let tokenToUse = token
      if (code) {
        const r = await core(env, request, "/sedra/agent/connect/redeem", { body: { code, client_name: st.client.name ?? undefined } })
        if (!r.ok || !r.json?.token) { await putState(env, s, st); await releaseAuthorization(env.AUTHZ_CLAIM, s); return loginPage(env, request, s, st, errText(r.json, "This code is not valid, expired or was already used.")) }
        tokenToUse = r.json.token
      }
      return (await complete(env, st, tokenToUse)).response
    }

    return new Response("Not found", { status: 404 })
  },
}

async function replaceTarget(env: Env, request: Request, token: string, st: AuthzState, tenant: string) {
  const q = new URLSearchParams({ client_name: st.client.name ?? "", client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri })
  const o = await core(env, request, `/sedra/app/ai/authorization-options?${q}`, { token, cimd: cimdOf(st) })
  const b = (o.json?.businesses ?? []).find((x: any) => x.tenant_id === tenant)
  // The person's own most recent connection of this same client (same client_id and return host; never someone else's).
  return b?.existing_connections?.find((x: any) => x.authorized_by_me)?.id
}

async function complete(env: Env, st: AuthzState, apiToken: string, label?: string): Promise<{ ok: boolean; response: Response }> {
  let actor
  try {
    actor = (await new FouladApi(env.FOULAD_API_URL, apiToken).catalog()).actor
  } catch {
    return { ok: false, response: page(env, "Invalid credential", `<h1>Credential rejected</h1><p class="err">Sedra did not accept this credential (revoked, expired or wrong).</p>`, { status: 401 }) }
  }
  try {
    const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
      request: st.oauthReq,
      userId: actor.id,
      metadata: { label: label ?? actor.name ?? actor.id },
      scope: st.oauthReq.scope?.length ? st.oauthReq.scope : ["sedra"],
      props: { apiToken, actorId: actor.id, actorName: actor.name },
    })
    return { ok: true, response: Response.redirect(redirectTo, 302) }
  } catch {
    return { ok: false, response: page(env, "Authorization error", `<h1>Could not finish connecting</h1><p class="err">Nothing was connected. Start the connection again from your AI assistant.</p>`, { status: 500 }) }
  }
}
