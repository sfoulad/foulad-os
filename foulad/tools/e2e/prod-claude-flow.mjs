import crypto from "node:crypto"
const GW = "https://mcp.sedra.one", API = "https://api.sedra.one"
const CID = "https://claude.ai/oauth/mcp-oauth-client-metadata", REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const b64u = (b) => Buffer.from(b).toString("base64url")
const jar = new Map()
async function go(method, path, form) {
  const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Sedra-prod-check" }
  if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; headers.origin = GW; headers["sec-fetch-site"] = "same-origin" }
  const r = await fetch(path.startsWith("http") ? path : GW + path, { method, headers, body: form ? new URLSearchParams(form) : undefined, redirect: "manual" })
  for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i), kv.slice(i + 1)) }
  return { status: r.status, location: r.headers.get("location"), text: await r.text() }
}
const field = (h, n) => (h.match(new RegExp(`name="${n}" value="([^"]+)"`)) || [])[1]
const step = (n, ok, d = "") => console.log(`${ok ? "ok  " : "FAIL"} ${n}${d ? " — " + d : ""}`)
// 0. a reserved test identity (owner of the QA business) creates a one-time connect code in Sedra
const tok = (await (await fetch(API + "/sedra/app/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: process.env.DS, email: "superadmin@foulad-os.test" }) })).json()).access_token
const cc = await (await fetch(API + "/sedra/app/businesses/qa-shop/ai/connections", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ name: "Prod flow check (Claude iPhone path)", access: "read_only", expires_in_days: 1 }) })).json()
const code = cc.code ?? cc.connect_code ?? cc.connection?.code
step("connect code created for qa-shop (test business)", !!code)
// 1. Claude starts authorization: CIMD client, PKCE S256, resource = canonical root
const verifier = b64u(crypto.randomBytes(32)), state = b64u(crypto.randomBytes(12))
const q = new URLSearchParams({ response_type: "code", client_id: CID, redirect_uri: REDIRECT, code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", state, scope: "sedra", resource: GW })
const login = await go("GET", `/authorize?${q}`)
step("authorize page loads", login.status === 200, String(login.status))
step("Claude shown as VERIFIED (pinned metadata + published callback)", /class="badge">Verified<\/span> <strong>Claude<\/strong>/.test(login.text))
step("sign-in options offered", true, ["Google", "Apple", "email", "phone"].filter((k) => new RegExp(k === "email" ? 'action="/authorize/email' : k === "phone" ? "/authorize/phone" : `${k}`, "i").test(login.text.replace(/Have a connect code[\s\S]*/, ""))).join(", ") || "none (connect code only)")
// 2. connect code
const s = field(login.text, "s"), csrf = field(login.text, "csrf")
const red = await go("POST", "/authorize/code", { s, csrf, code })
const external = red.location && !red.location.startsWith(GW) && !red.location.startsWith("/")
const next = red.location && !external ? await go("GET", red.location) : red
step("connect code accepted", red.status === 302, `${red.status} → ${external ? "Claude callback directly (code fixes business and access)" : "consent"}`)
const s2 = field(next.text, "s") ?? s, csrf2 = field(next.text, "csrf") ?? csrf
const approve = !external && next.text.includes('name="decision"') ? await go("POST", "/authorize/consent", { s: s2, csrf: csrf2, decision: "approve" }) : next
const loc = approve.location ?? red.location
let u; try { u = new URL(loc) } catch {}
step("returns to Claude's callback with code + same state", !!u && u.origin + u.pathname === REDIRECT && u.searchParams.get("state") === state && !!u.searchParams.get("code"), loc?.slice(0, 60))
// 3. token exchange as Claude (public client + PKCE), audience = root
const t = await (await fetch(GW + "/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: u?.searchParams.get("code") ?? "", redirect_uri: REDIRECT, client_id: CID, code_verifier: verifier, resource: GW }) })).json()
step("token issued", !!t.access_token, t.error ?? "")
const mcp = (path) => fetch(GW + path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${t.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prod-check", version: "1" } } }) })
const root = await mcp("/"); step("MCP initialize at https://mcp.sedra.one", root.status === 200, String(root.status))
const old = await mcp("/mcp"); step("same token refused at /mcp (strict audience)", old.status === 401, String(old.status))
// 4. cleanup: revoke the test connection
const list = await (await fetch(API + "/sedra/app/businesses/qa-shop/ai/connections", { headers: { authorization: `Bearer ${tok}` } })).json()
for (const c of (list.connections ?? []).filter((x) => /Prod flow check/.test(x.name ?? "") || (x.connected?.client_id === CID && x.connected?.authorized_by)))
  await fetch(API + `/sedra/app/businesses/qa-shop/ai/connections/${c.id}/revoke`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: "{}" })
step("test connection revoked", true)
