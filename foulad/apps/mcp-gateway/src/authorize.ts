import { FouladApi, isFouladToken } from "./foulad-api"
import type { Env } from "./index"

/**
 * Sedra MCP authorization: OAuth 2.1 (PKCE, dynamic client registration and tokens are handled by
 * @cloudflare/workers-oauth-provider) with Sedra login and consent.
 *
 * 1. /authorize parses and validates the client's request (redirect URI must match its registration).
 * 2. The person signs in with their existing Sedra account (email code, Google, Apple, phone when enabled), or is
 *    already signed in on this gateway (opaque session id cookie; the Sedra refresh token stays server-side in KV
 *    and rotates on use).
 * 3. Consent: business, requesting assistant, access level and permissions; approve or deny.
 * 4. Approve: Sedra Core creates the AI connection (owner only, audited, revocable in the Sedra app) and returns its
 *    credential, which goes straight into the encrypted OAuth grant. The assistant receives an OAuth access token.
 * Alternatives kept: the one-time connect code from the Sedra app, and a Sedra API credential (developers).
 */

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const SESSION_TTL = 30 * 86400
const STATE_TTL = 1200

type Opts = { scripts?: boolean; status?: number; headers?: Record<string, string> }
function securityHeaders(scripts: boolean) {
  const csp = [
    "default-src 'none'",
    "img-src https://media.sedra.one https://*.gstatic.com https://*.googleusercontent.com data:",
    "style-src 'unsafe-inline' https://fonts.bunny.net https://accounts.google.com",
    "font-src https://fonts.bunny.net",
    scripts ? "script-src https://accounts.google.com/gsi/client https://appleid.cdn-apple.com https://www.gstatic.com https://www.google.com https://apis.google.com 'self'" : "script-src 'none'",
    scripts ? "frame-src https://accounts.google.com https://www.google.com https://*.firebaseapp.com" : "frame-src 'none'",
    scripts ? "connect-src 'self' https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com" : "connect-src 'self'",
    "form-action 'self' https://appleid.apple.com",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; ")
  return { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": csp, "x-frame-options": "DENY", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" }
}

/** Sedra page in the Midad design family (Figtree, black and white, centred card). */
function page(title: string, body: string, o: Opts = {}) {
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
label{display:block;margin-top:1rem;font-weight:500;font-size:.875rem;color:var(--slate-700)}
input[type=text],input[type=email],input[type=password],input[type=tel],select{display:block;width:100%;margin-top:.25rem;padding:.55rem .75rem;font:inherit;font-size:.875rem;color:var(--slate-900);border:1px solid var(--slate-300);border-radius:.5rem;background:#fff}
input:focus,select:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
.opt{display:flex;gap:.6rem;align-items:flex-start;margin-top:.5rem;padding:.6rem .75rem;border:1px solid var(--slate-200);border-radius:.5rem;font-weight:400}.opt input{margin-top:.25rem}.opt small{display:block;color:var(--slate-500)}
.opt.disabled{opacity:.55}
button{margin-top:1.25rem;width:100%;min-height:44px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:inherit;font-weight:600;cursor:pointer}button:hover{background:#2a2a2a}
button.ghost{background:#fff;color:var(--ink);border:1px solid var(--slate-300)}button.ghost:hover{background:var(--slate-50)}
.row{display:flex;gap:.75rem}.row button{flex:1}
.sep{display:flex;align-items:center;gap:.75rem;margin:1.25rem 0 0;color:var(--slate-400);font-size:.75rem}.sep:before,.sep:after{content:"";flex:1;border-top:1px solid var(--slate-200)}
.who{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.75rem;font-size:.8125rem;color:var(--slate-500)}.who a{color:var(--slate-700)}
ul.plain{margin:.5rem 0 0;padding-left:1.1rem;font-size:.8125rem;color:var(--slate-500)}
.err{color:var(--err);font-weight:600}code{font-size:.75rem}.foot{margin-top:1.5rem;font-size:.75rem;color:var(--slate-400)}.foot a{color:inherit;text-decoration:none}.foot a+a{margin-inline-start:1rem}
#appleid-signin{height:44px;margin-top:.75rem;cursor:pointer}.g_id_signin{margin-top:1rem}
</style></head><body><div class="shell"><a class="brand" href="https://sedra.one/"><img src="https://media.sedra.one/media/brand/sedra-icon-transparent-512.png" alt="" width="36" height="37">Sedra</a>
<div class="card">${body}</div><p class="foot"><a href="https://sedra.one/privacy">Privacy</a><a href="https://sedra.one/terms">Terms</a><a href="https://sedra.one/support">Support</a></p></div></body></html>`,
    { status: o.status ?? 200, headers: { ...securityHeaders(!!o.scripts), ...(o.headers ?? {}) } }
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

const api = (env: Env) => env.FOULAD_API_URL.replace(/\/$/, "")
async function core(env: Env, request: Request, path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const r = await fetch(`${api(env)}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", "user-agent": "sedra-mcp-gateway/0.4", "x-forwarded-for": request.headers.get("cf-connecting-ip") ?? "", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const j: any = await r.json().catch(() => null)
  return { ok: r.ok, status: r.status, json: j }
}
const errText = (j: any, fallback: string) => j?.error?.user_message?.en && j?.error?.message ? j.error.message : (j?.error?.message ?? fallback)
const rand = (n = 24) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }
async function sha256hex(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") }
const secure = (env: Env) => env.PUBLIC_URL.startsWith("https://")
const cookieName = (env: Env) => (secure(env) ? "__Host-sedra_sid" : "sedra_sid")
function readCookie(request: Request, name: string) {
  const m = (request.headers.get("cookie") ?? "").split(/;\s*/).find((p) => p.startsWith(`${name}=`))
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null
}
const setCookie = (env: Env, sid: string, maxAge = SESSION_TTL) => `${cookieName(env)}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(env) ? "; Secure" : ""}`

type AuthzState = { oauthReq: any; client: { name: string | null; client_id: string }; csrf: string; sid?: string; apple_nonce?: string }
async function getState(env: Env, s: string | null): Promise<AuthzState | null> {
  if (!s || !/^[A-Za-z0-9_-]{20,64}$/.test(s)) return null
  const raw = await env.OAUTH_KV.get(`authz:${s}`)
  return raw ? JSON.parse(raw) : null
}
const putState = (env: Env, s: string, st: AuthzState) => env.OAUTH_KV.put(`authz:${s}`, JSON.stringify(st), { expirationTtl: STATE_TTL })

type Session = { refresh: string; access?: string; access_exp?: number; user_id?: string; name?: string | null; email?: string | null }
async function createSession(env: Env, tokens: { access_token: string; refresh_token: string; expires_in: number }) {
  const sid = rand(32)
  await env.OAUTH_KV.put(`sess:${sid}`, JSON.stringify({ refresh: tokens.refresh_token, access: tokens.access_token, access_exp: Date.now() + (tokens.expires_in - 60) * 1000 } satisfies Session), { expirationTtl: SESSION_TTL })
  return sid
}
/** Returns a valid Sedra access token for the browser's session (refreshing and rotating), or null. */
async function sessionToken(env: Env, request: Request): Promise<{ sid: string; access: string } | null> {
  const sid = readCookie(request, cookieName(env))
  if (!sid || !/^[A-Za-z0-9_-]{30,64}$/.test(sid)) return null
  const raw = await env.OAUTH_KV.get(`sess:${sid}`)
  if (!raw) return null
  const s: Session = JSON.parse(raw)
  if (s.access && s.access_exp && s.access_exp > Date.now()) return { sid, access: s.access }
  const r = await core(env, request, "/sedra/app/auth/refresh", { body: { refresh_token: s.refresh } })
  if (!r.ok || !r.json?.access_token) { await env.OAUTH_KV.delete(`sess:${sid}`); return null }
  await env.OAUTH_KV.put(`sess:${sid}`, JSON.stringify({ ...s, refresh: r.json.refresh_token, access: r.json.access_token, access_exp: Date.now() + (r.json.expires_in - 60) * 1000 }), { expirationTtl: SESSION_TTL })
  return { sid, access: r.json.access_token }
}
async function signedIn(env: Env, s: string, tokens: any) {
  const sid = await createSession(env, tokens)
  return new Response(null, { status: 303, headers: { location: `/authorize/consent?s=${encodeURIComponent(s)}`, "set-cookie": setCookie(env, sid), "cache-control": "no-store" } })
}
function denyRedirect(oauthReq: any, error = "access_denied", description = "The person declined the request") {
  const u = new URL(oauthReq.redirectUri)
  u.searchParams.set("error", error)
  u.searchParams.set("error_description", description)
  if (oauthReq.state) u.searchParams.set("state", oauthReq.state)
  return Response.redirect(u.toString(), 302)
}
const expired = () => page("Expired", `<h1>Request expired</h1><p>Start the connection again from your AI assistant.</p>`, { status: 400 })
const clientHeader = (st: AuthzState) => {
  let host = ""
  try { host = new URL(st.oauthReq.redirectUri).host } catch {}
  return `<p><strong>${esc(st.client.name ?? "An AI assistant")}</strong> wants to connect to your Sedra business.</p><p class="kv">Returns to: <code>${esc(host)}</code></p>`
}

/* ---------------------------------------------------------------- pages */

async function loginPage(env: Env, request: Request, s: string, st: AuthzState, message?: string) {
  const prov = await core(env, request, "/sedra/app/auth/providers")
  const p = prov.json ?? {}
  const google = env.GOOGLE_WEB_CLIENT_ID && (p.providers ?? []).some((x: any) => x.id === "google")
  const apple = env.APPLE_SERVICES_ID && (p.providers ?? []).some((x: any) => x.id === "apple")
  const phone = p.phone?.available && p.phone?.web
  const email = p.email?.available !== false
  const anyLogin = google || apple || email || phone
  const origin = env.PUBLIC_URL.replace(/\/$/, "")
  if (apple && !st.apple_nonce) { st.apple_nonce = rand(24); await putState(env, s, st) }
  const appleNonce = apple ? await sha256hex(st.apple_nonce!) : ""
  const head = `${google ? `<script src="https://accounts.google.com/gsi/client" async></script>` : ""}${apple ? `<meta name="appleid-signin-client-id" content="${esc(env.APPLE_SERVICES_ID)}"><meta name="appleid-signin-scope" content="name email"><meta name="appleid-signin-redirect-uri" content="${esc(origin)}/authorize/apple"><meta name="appleid-signin-state" content="${esc(s)}"><meta name="appleid-signin-nonce" content="${esc(appleNonce)}"><meta name="appleid-signin-use-popup" content="false"><script src="https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js" async></script>` : ""}`
  return page("Sign in to Sedra", `${head}<h1>${anyLogin ? "Sign in to connect" : "Connect an AI assistant"}</h1>${clientHeader(st)}
${message ? `<p class="err">${esc(message)}</p>` : ""}
${google ? `<div id="g_id_onload" data-client_id="${esc(env.GOOGLE_WEB_CLIENT_ID)}" data-ux_mode="redirect" data-login_uri="${esc(origin)}/authorize/google?s=${esc(s)}" data-auto_prompt="false"></div><div class="g_id_signin" data-type="standard" data-size="large" data-width="320" data-text="continue_with"></div>` : ""}
${apple ? `<div id="appleid-signin" data-color="black" data-border="false" data-type="continue" data-height="44"></div>` : ""}
${email ? `${google || apple ? `<div class="sep">or with email</div>` : ""}
<form method="post" action="/authorize/email/start" autocomplete="on"><input type="hidden" name="s" value="${esc(s)}">
<label for="e">Email</label><input id="e" type="email" name="email" required maxlength="254" autocomplete="email">
<button type="submit">Send a sign-in code</button></form>` : ""}
${phone ? `<p class="kv" style="margin-top:1rem"><a href="/authorize/phone?s=${esc(s)}">Sign in with your mobile number</a></p>` : ""}
${anyLogin ? "" : `<p>In the Sedra app, open <strong>AI &amp; Integrations</strong>, choose <strong>Connect an AI assistant</strong> and enter the code it shows.</p>`}
<details style="margin-top:1.25rem"${anyLogin ? "" : " open"}><summary class="kv">Have a connect code from the Sedra app?</summary>
<form method="post" action="/authorize/code" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}">
<label for="c">Connect code</label><input id="c" type="text" name="code" required placeholder="SDR-XXXX-XXXX" spellcheck="false" autocapitalize="characters" maxlength="20" pattern="[A-Za-z0-9-]{8,20}">
<button type="submit">Connect with code</button></form>
<details style="margin-top:.75rem"><summary class="kv">Developers: use a Sedra API credential</summary>
<form method="post" action="/authorize/code" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}">
<label for="t">Sedra API credential</label><input id="t" type="password" name="token" placeholder="sdr_ai_..." spellcheck="false">
<button type="submit">Authorize</button></form></details></details>
<div class="sep">or</div><form method="post" action="/authorize/consent"><input type="hidden" name="s" value="${esc(s)}"><input type="hidden" name="csrf" value="${esc(st.csrf)}"><input type="hidden" name="decision" value="deny"><button class="ghost" type="submit">Cancel and return to the assistant</button></form>`, { scripts: !!(google || apple) })
}

async function consentPage(env: Env, request: Request, s: string, st: AuthzState, token: string, message?: string) {
  const q = new URLSearchParams({ client_name: st.client.name ?? "", client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri })
  const [me, opt] = await Promise.all([core(env, request, "/sedra/app/me", { token }), core(env, request, `/sedra/app/ai/authorization-options?${q}`, { token })])
  if (!opt.ok) return page("Sedra", `<h1>Cannot continue</h1><p class="err">${esc(errText(opt.json, "Sedra could not load your businesses."))}</p>`, { status: 400 })
  const o = opt.json
  const name = me.json?.user?.name || me.json?.user?.email || "your Sedra account"
  const usable = o.businesses.filter((b: any) => b.can_authorize)
  const access = o.access_levels as any[]
  const assistantScopes = access.find((a) => a.key === "assistant")?.scopes ?? []
  const readScopes = new Set((access.find((a) => a.key === "read_only")?.scopes ?? []).map((x: any) => x.scope))
  const reasonText: Record<string, string> = { owner_only: "Only the owner can connect an assistant", business_suspended: "Business not active", phone_verification_required: "Verify your mobile number in the Sedra app first" }
  const body = `<h1>Allow access?</h1>${clientHeader(st)}
<div class="who"><span>Signed in as <strong>${esc(name)}</strong></span><a href="/authorize/signout?s=${esc(s)}">Not you?</a></div>
${message ? `<p class="err">${esc(message)}</p>` : ""}
${!o.businesses.length ? `<p class="err">This account has no business yet.</p><p>Create your business in the Sedra app, then connect again.</p>` : `
<form method="post" action="/authorize/consent"><input type="hidden" name="s" value="${esc(s)}"><input type="hidden" name="csrf" value="${esc(st.csrf)}">
<h2>Business</h2>
${o.businesses.map((b: any, i: number) => `<label class="opt${b.can_authorize ? "" : " disabled"}"><input type="radio" name="tenant" value="${esc(b.tenant_id)}" ${b.can_authorize ? "" : "disabled"} ${b.can_authorize && b.tenant_id === usable[0]?.tenant_id ? "checked" : ""} required><span>${esc(b.name)}${b.is_test_business ? " (test)" : ""}<small>${b.can_authorize ? `Your role: ${esc(b.role)}` : esc(reasonText[b.reason] ?? b.reason)}${b.existing_connections?.length ? ` · already connected ${b.existing_connections.length}×` : ""}</small></span></label>`).join("")}
${usable.some((b: any) => b.existing_connections?.length) ? `<label class="opt"><input type="checkbox" name="replace" value="1" checked><span>Replace the earlier connection of this assistant<small>The previous connection is disconnected after you approve.</small></span></label>` : ""}
<h2>Access</h2>
${access.map((a: any) => `<label class="opt"><input type="radio" name="access" value="${esc(a.key)}" ${a.default ? "checked" : ""} required><span>${esc(a.label.en)}</span></label>`).join("")}
<h2>Permissions</h2><p class="kv">Untick anything you do not want to allow. Read-only access uses only the reading permissions.</p>
${assistantScopes.map((x: any) => `<label class="opt"><input type="checkbox" name="scope" value="${esc(x.scope)}" checked><span>${esc(x.en)}<small>${esc(x.scope)}${readScopes.has(x.scope) ? "" : " · assistant access only"}</small></span></label>`).join("")}
<h2>Always yours to decide</h2><ul class="plain">${o.human_only.map((h: any) => `<li>${esc(h.en)}</li>`).join("")}</ul>
<label for="d">Connection expires after</label><select id="d" name="days"><option value="30">30 days</option><option value="90" selected>90 days</option><option value="180">180 days</option><option value="365">1 year</option></select>
<div class="row"><button class="ghost" type="submit" name="decision" value="deny" formnovalidate>Deny</button><button type="submit" name="decision" value="approve" ${usable.length ? "" : "disabled"}>Allow</button></div>
<p class="kv">You can change permissions or disconnect at any time in the Sedra app (AI &amp; Integrations).</p></form>`}`
  return page("Allow access", body)
}

/* ---------------------------------------------------------------- handler */

export const authorizeHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const form = request.method === "POST" ? await request.formData().catch(() => null) : null
    const f = (k: string) => String(form?.get(k) ?? "").trim()

    if (url.pathname === "/health") return Response.json({ service: "sedra-mcp", ok: true })

    if (url.pathname === "/" && request.method === "GET") {
      return page("Sedra MCP gateway", `<h1>Sedra MCP gateway</h1>
<p>Remote MCP endpoint for authorized AI assistants (bring your own AI).</p>
<p class="kv">Endpoint: <code>${esc(url.origin)}/mcp</code> (Streamable HTTP)<br>Auth: OAuth 2.1 with PKCE and dynamic client registration. Sign in with your Sedra account and choose the business and permissions (or use a one-time connect code from the Sedra app). Developers can send a Sedra API credential as a Bearer token.</p>
<p>Guide: <a href="https://developers.sedra.one/ai/claude/">Connect Claude to Sedra</a></p>`)
    }

    // 1. OAuth authorization request (validated by the OAuth provider: client, redirect URI, PKCE, scope).
    if (url.pathname === "/authorize" && request.method === "GET") {
      let oauthReq
      try {
        oauthReq = await env.OAUTH_PROVIDER.parseAuthRequest(request)
      } catch (e: any) {
        return page("Authorization error", `<h1>Invalid request</h1><p class="err">${esc(e?.description ?? e?.message ?? "Invalid authorization request")}</p>`, { status: 400 })
      }
      // Strict redirect policy (on top of exact matching against the client's registered URIs): https, http only on
      // loopback for native apps (RFC 8252), or a private-use app scheme. Anything else is refused without redirecting.
      const bad = redirectProblem(oauthReq.redirectUri)
      if (bad) return page("Authorization error", `<h1>Unsupported redirect</h1><p class="err">${esc(bad)}</p>`, { status: 400 })
      const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId).catch(() => null)
      const s = rand(24)
      const st: AuthzState = { oauthReq, client: { name: client?.clientName ?? null, client_id: oauthReq.clientId }, csrf: rand(24) }
      await putState(env, s, st)
      const sess = await sessionToken(env, request)
      if (sess) return Response.redirect(`${url.origin}/authorize/consent?s=${encodeURIComponent(s)}`, 302)
      return loginPage(env, request, s, st)
    }

    // 2a. Email code sign-in.
    if (url.pathname === "/authorize/email/start" && request.method === "POST") {
      const s = f("s"); const st = await getState(env, s)
      if (!st) return expired()
      const email = f("email").toLowerCase()
      const r = await core(env, request, "/sedra/app/auth/email/start", { body: { email } })
      if (!r.ok) return loginPage(env, request, s, st, errText(r.json, "Could not send a code to this email."))
      return page("Enter your code", `<h1>Check your email</h1>${clientHeader(st)}<p>We sent a 6-digit code to <strong>${esc(email)}</strong>. It is valid for 10 minutes.</p>
<form method="post" action="/authorize/email/verify" autocomplete="off"><input type="hidden" name="s" value="${esc(s)}"><input type="hidden" name="email" value="${esc(email)}">
<label for="code">Code</label><input id="code" type="text" name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code">
<button type="submit">Sign in</button></form>`)
    }
    if (url.pathname === "/authorize/email/verify" && request.method === "POST") {
      const s = f("s"); const st = await getState(env, s)
      if (!st) return expired()
      const r = await core(env, request, "/sedra/app/auth/email/verify", { body: { email: f("email"), code: f("code"), device_name: `MCP authorization (${st.client.name ?? "assistant"})` } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "That code did not work. Ask for a new one."))
      return signedIn(env, s, r.json)
    }

    // 2b. Google (Google Identity Services redirect mode; double-submit CSRF cookie set by Google).
    if (url.pathname === "/authorize/google" && request.method === "POST") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired()
      const csrfBody = f("g_csrf_token"), csrfCookie = readCookie(request, "g_csrf_token")
      if (!csrfBody || csrfBody !== csrfCookie) return loginPage(env, request, s!, st, "Google sign-in could not be verified. Try again.")
      const r = await core(env, request, "/sedra/app/auth/google", { body: { id_token: f("credential"), device_name: "MCP authorization" } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s!, st, errText(r.json, "Google sign-in failed."))
      return signedIn(env, s!, r.json)
    }

    // 2c. Sign in with Apple (form_post with id_token; nonce bound to this authorization).
    if (url.pathname === "/authorize/apple" && request.method === "POST") {
      const s = f("state"); const st = await getState(env, s)
      if (!st || !st.apple_nonce) return expired()
      let fullName: string | undefined
      try { const u = JSON.parse(f("user") || "null"); fullName = [u?.name?.firstName, u?.name?.lastName].filter(Boolean).join(" ") || undefined } catch {}
      const r = await core(env, request, "/sedra/app/auth/apple", { body: { identity_token: f("id_token"), nonce: st.apple_nonce, full_name: fullName, device_name: "MCP authorization" } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "Apple sign-in failed."))
      return signedIn(env, s, r.json)
    }

    // 2d. Phone (Firebase), only when Sedra enables merchant phone sign-in.
    if (url.pathname === "/authorize/phone" && request.method === "GET") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired()
      const prov = await core(env, request, "/sedra/app/auth/providers")
      const web = prov.json?.phone?.available ? prov.json.phone.web : null
      if (!web) return loginPage(env, request, s!, st, "Phone sign-in is not available yet.")
      return page("Sign in with your mobile", `<h1>Sign in with your mobile number</h1>${clientHeader(st)}
<div id="phone-app" data-s="${esc(s)}" data-api-key="${esc(web.api_key)}" data-auth-domain="${esc(web.auth_domain)}" data-project-id="${esc(web.project_id)}"></div>
<label for="pn">Mobile number</label><input id="pn" type="tel" autocomplete="tel" placeholder="+973 3XXX XXXX">
<div id="recaptcha"></div><button id="send" type="button">Send code</button>
<label for="pc">Code</label><input id="pc" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
<button id="verify" type="button">Sign in</button><p id="perr" class="err"></p>
<form id="pf" method="post" action="/authorize/phone"><input type="hidden" name="s" value="${esc(s)}"><input type="hidden" name="id_token" id="pt"></form>
<script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js"></script><script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js"></script><script src="/authorize/phone.js"></script>`, { scripts: true })
    }
    if (url.pathname === "/authorize/phone.js") {
      return new Response(`(function(){var d=document.getElementById("phone-app").dataset;firebase.initializeApp({apiKey:d.apiKey,authDomain:d.authDomain,projectId:d.projectId});var auth=firebase.auth();var v=new firebase.auth.RecaptchaVerifier("recaptcha",{size:"invisible"});var conf=null;var e=document.getElementById("perr");
document.getElementById("send").onclick=function(){e.textContent="";auth.signInWithPhoneNumber(document.getElementById("pn").value,v).then(function(c){conf=c}).catch(function(x){e.textContent=x.message})};
document.getElementById("verify").onclick=function(){if(!conf){e.textContent="Send the code first";return}conf.confirm(document.getElementById("pc").value).then(function(r){return r.user.getIdToken()}).then(function(t){document.getElementById("pt").value=t;document.getElementById("pf").submit()}).catch(function(x){e.textContent=x.message})}})();`, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } })
    }
    if (url.pathname === "/authorize/phone" && request.method === "POST") {
      const s = f("s"); const st = await getState(env, s)
      if (!st) return expired()
      const r = await core(env, request, "/sedra/app/auth/phone", { body: { provider: "firebase", id_token: f("id_token"), device_name: "MCP authorization" } })
      if (!r.ok || !r.json?.access_token) return loginPage(env, request, s, st, errText(r.json, "Phone sign-in failed."))
      return signedIn(env, s, r.json)
    }

    // 3. Consent (signed-in session required; CSRF token bound to the authorization and the session).
    if (url.pathname === "/authorize/consent" && request.method === "GET") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired()
      const sess = await sessionToken(env, request)
      if (!sess) return loginPage(env, request, s!, st)
      if (st.sid !== sess.sid) { st.sid = sess.sid; await putState(env, s!, st) }
      return consentPage(env, request, s!, st, sess.access)
    }
    if (url.pathname === "/authorize/consent" && request.method === "POST") {
      const s = f("s"); const st = await getState(env, s)
      if (!st) return expired()
      const origin = request.headers.get("origin")
      if (origin && origin !== url.origin) return page("Blocked", `<h1>Request blocked</h1>`, { status: 403 })
      if (!f("csrf") || f("csrf") !== st.csrf) return expired()
      if (f("decision") === "deny") {
        await env.OAUTH_KV.delete(`authz:${s}`)
        return denyRedirect(st.oauthReq)
      }
      const sess = await sessionToken(env, request)
      if (!sess || st.sid !== sess.sid) return loginPage(env, request, s, st, "Sign in again to continue.")
      const tenant = f("tenant")
      const scopes = (form?.getAll("scope") ?? []).map(String)
      const r = await core(env, request, "/sedra/app/ai/authorizations", {
        token: sess.access,
        body: {
          tenant, access: f("access") === "assistant" ? "assistant" : "read_only",
          scopes: scopes.length ? scopes : undefined, intersect_scopes: true,
          expires_in_days: Math.min(365, Math.max(1, Number(f("days")) || 90)),
          client: { name: st.client.name ?? undefined, client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri },
          ...(f("replace") === "1" ? { replace_connection_id: await replaceTarget(env, request, sess.access, st, tenant) } : {}),
        },
      })
      if (!r.ok || !r.json?.token) return consentPage(env, request, s, st, sess.access, errText(r.json, "Sedra did not accept this authorization."))
      await env.OAUTH_KV.delete(`authz:${s}`)
      return complete(env, st, r.json.token, `${st.client.name ?? "AI assistant"} · ${r.json.connection.tenant.name}`)
    }

    if (url.pathname === "/authorize/signout") {
      const sid = readCookie(request, cookieName(env))
      if (sid) await env.OAUTH_KV.delete(`sess:${sid}`)
      const s = url.searchParams.get("s")
      return new Response(null, { status: 303, headers: { location: s ? `/authorize/resume?s=${encodeURIComponent(s)}` : "/", "set-cookie": setCookie(env, "", 0) } })
    }
    if (url.pathname === "/authorize/resume") {
      const s = url.searchParams.get("s"); const st = await getState(env, s)
      if (!st) return expired()
      return loginPage(env, request, s!, st)
    }

    // Alternative: one-time connect code (from the Sedra app) or a developer credential.
    // POST /authorize with state_id is the earlier form of the same request (kept for compatibility).
    if ((url.pathname === "/authorize/code" || url.pathname === "/authorize") && request.method === "POST") {
      const s = f("s") || f("state_id"); const st = await getState(env, s)
      if (!st) return expired()
      const code = f("code"), token = f("token")
      let tokenToUse = token
      if (code) {
        const r = await core(env, request, "/sedra/agent/connect/redeem", { body: { code, client_name: st.client.name ?? undefined } })
        if (!r.ok || !r.json?.token) return loginPage(env, request, s, st, errText(r.json, "This code is not valid, expired or was already used."))
        tokenToUse = r.json.token
      }
      if (!isFouladToken(tokenToUse)) return loginPage(env, request, s, st, "Enter the connect code from the Sedra app.")
      await env.OAUTH_KV.delete(`authz:${s}`)
      return complete(env, st, tokenToUse)
    }

    return new Response("Not found", { status: 404 })
  },
}

async function replaceTarget(env: Env, request: Request, token: string, st: AuthzState, tenant: string) {
  const q = new URLSearchParams({ client_name: st.client.name ?? "", client_id: st.client.client_id, redirect_uri: st.oauthReq.redirectUri })
  const o = await core(env, request, `/sedra/app/ai/authorization-options?${q}`, { token })
  const b = (o.json?.businesses ?? []).find((x: any) => x.tenant_id === tenant)
  // The person's own most recent connection of this assistant (never someone else's).
  return b?.existing_connections?.find((x: any) => x.authorized_by_me)?.id
}

async function complete(env: Env, st: AuthzState, apiToken: string, label?: string) {
  let actor
  try {
    actor = (await new FouladApi(env.FOULAD_API_URL, apiToken).catalog()).actor
  } catch {
    return page("Invalid credential", `<h1>Credential rejected</h1><p class="err">Sedra did not accept this credential (revoked, expired or wrong).</p>`, { status: 401 })
  }
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: st.oauthReq,
    userId: actor.id,
    metadata: { label: label ?? actor.name ?? actor.id },
    scope: st.oauthReq.scope?.length ? st.oauthReq.scope : ["sedra"],
    props: { apiToken, actorId: actor.id, actorName: actor.name },
  })
  return Response.redirect(redirectTo, 302)
}
