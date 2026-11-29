/** Authorization-page security helpers. Offline, pure. */
import test from "node:test"
import assert from "node:assert/strict"
import nodeCrypto from "node:crypto"
import {
  accessCacheUntil, ACCESS_CACHE_MS, cimdHost, cleanClientName, clientIdentity, csp, googleCookieName, googleLoginUri, googleStateCookie, isSameOriginPost,
  openSession, sealSession, SESSION_ABSOLUTE_S, SESSION_IDLE_S, sessionCookie, sessionTtl, signedClientIpHeaders,
} from "../src/security.ts"

const PROD = "https://mcp.sedra.one"

test("a redirect host alone never verifies a client (DCR is unverified, even returning to claude.ai)", () => {
  const dcr = clientIdentity({ clientId: "Xk2c9AbQ1pLm0zR7", clientName: "Claude", isCimd: false })
  assert.deepEqual([dcr.verified_domain, dcr.verified_platform, dcr.metadata_host], [null, null, null])
  assert.equal(dcr.name, "Claude")
})

test("only a CIMD client on an exact allowlisted host is verified", () => {
  const cc = clientIdentity({ clientId: "https://claude.ai/oauth/claude-code-client-metadata", clientName: "Claude Code", isCimd: true, redirectIsLoopback: true })
  assert.equal(cc.verified_domain, "claude.ai")
  assert.equal(cc.verified_platform, "Claude")
  assert.equal(cc.redirect_loopback, true)
  const other = clientIdentity({ clientId: "https://agent.acme.example/client.json", clientName: "Acme", isCimd: true })
  assert.equal(other.verified_domain, null)
  assert.equal(other.metadata_host, "agent.acme.example")
  for (const id of ["https://evilclaude.ai/x", "https://claude.ai.evil.example/x", "https://foo.claude.ai/x"]) assert.equal(clientIdentity({ clientId: id, isCimd: true }).verified_domain, null, id)
  // The library must have resolved it as CIMD; a URL-looking string alone is not enough.
  assert.equal(clientIdentity({ clientId: "https://claude.ai/x", isCimd: false }).verified_domain, null)
  for (const id of ["http://claude.ai/x", "https://127.0.0.1/x", "https://[::1]/x", "https://claude.ai", "https://localhost/x"]) assert.equal(cimdHost(id), null, id)
})

test("self-declared names lose control, format and bidi characters; a missing name is not the client_id", () => {
  assert.equal(cleanClientName("Cla‮ude\u0000​  Code\n"), "Claude Code")
  assert.equal(cleanClientName("‮⁦"), null)
  assert.equal(clientIdentity({ clientId: "abc", clientName: "abc", isCimd: false }).name, null)
})

test("gateway session: 7 days idle, 30 days absolute; cached access token at most 5 minutes", () => {
  const now = Date.now()
  assert.equal(sessionTtl({}), 0)
  assert.equal(sessionTtl({ created_at: now, seen_at: now }, now), SESSION_IDLE_S)
  assert.equal(sessionTtl({ created_at: now - 8 * 86400e3, seen_at: now - 8 * 86400e3 }, now), 0)
  assert.equal(sessionTtl({ created_at: now - 29.5 * 86400e3, seen_at: now }, now), Math.floor(0.5 * 86400))
  assert.equal(sessionTtl({ created_at: now - SESSION_ABSOLUTE_S * 1000 - 1, seen_at: now }, now), 0)
  assert.equal(accessCacheUntil(1800, now), now + ACCESS_CACHE_MS)
  assert.equal(accessCacheUntil(120, now), now + 60_000)
})

test("cookies: session is __Host-, HttpOnly, Lax; the Google state cookie is SameSite=None; Secure and short-lived", () => {
  assert.match(sessionCookie(PROD, "abc"), /^__Host-sedra_sid=abc; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/)
  const g = googleStateCookie(PROD, "state123")
  assert.match(g, /^__Host-sedra_gstate=state123; Path=\/; HttpOnly; Max-Age=600; SameSite=None; Secure$/)
  assert.equal(googleCookieName(PROD), "__Host-sedra_gstate")
  // Exactly the redirect URI registered with Google: no query string.
  assert.equal(googleLoginUri(PROD), "https://mcp.sedra.one/authorize/google")
  assert.equal(googleLoginUri(`${PROD}/`), "https://mcp.sedra.one/authorize/google")
})

test("form posts must be same-origin (login CSRF and session swap)", () => {
  const req = (h) => new Request(`${PROD}/authorize/email/start`, { method: "POST", headers: h })
  assert.equal(isSameOriginPost(req({ origin: PROD }), PROD), true)
  assert.equal(isSameOriginPost(req({}), PROD), true)
  assert.equal(isSameOriginPost(req({ origin: "https://evil.example" }), PROD), false)
  assert.equal(isSameOriginPost(req({ "sec-fetch-site": "cross-site" }), PROD), false)
  assert.equal(isSameOriginPost(req({ "sec-fetch-site": "same-site" }), PROD), false)
  assert.equal(isSameOriginPost(req({ "sec-fetch-site": "same-origin", origin: PROD }), PROD), true)
})

test("CSP lists exact script URLs per page and no scripts elsewhere", () => {
  assert.match(csp("none", PROD), /script-src 'none'/)
  const g = csp("google", PROD)
  assert.match(g, /script-src https:\/\/accounts\.google\.com\/gsi\/client;/)
  assert.doesNotMatch(g, /script-src[^;]*'self'/)
  const p = csp("phone", PROD)
  assert.match(p, /firebasejs\/10\.14\.1\/firebase-app-compat\.js/)
  assert.match(p, /https:\/\/mcp\.sedra\.one\/authorize\/phone\.js/)
  for (const c of [g, p, csp("apple", PROD)]) { assert.match(c, /frame-ancestors 'none'/); assert.match(c, /base-uri 'none'/) }
})

test("session records are sealed at rest when a key is set", async () => {
  const key = "k".repeat(40)
  const sealed = await sealSession({ refresh: "fos_rt_secret" }, key)
  assert.match(sealed, /^enc:v1:/)
  assert.ok(!sealed.includes("fos_rt_secret"))
  assert.deepEqual(await openSession(sealed, key), { refresh: "fos_rt_secret" })
  assert.equal(await openSession(sealed, "x".repeat(40)), null)
  assert.equal(await openSession(sealed, undefined), null)
  assert.deepEqual(await openSession(await sealSession({ a: 1 }), undefined), { a: 1 })
})

test("the signed client-IP header matches Sedra Core's HMAC (clientIp)", async () => {
  const secret = "s".repeat(40)
  const h = await signedClientIpHeaders("203.0.113.9", secret, 1_800_000_000_000)
  const want = nodeCrypto.createHmac("sha256", secret).update(`203.0.113.9.${h["x-sedra-client-ip-ts"]}`).digest("base64url")
  assert.equal(h["x-sedra-client-ip-sig"], want)
  assert.deepEqual(await signedClientIpHeaders("203.0.113.9", undefined), {})
  assert.deepEqual(await signedClientIpHeaders(null, secret), {})
})
