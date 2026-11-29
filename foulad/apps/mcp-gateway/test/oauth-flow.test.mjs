/** Full OAuth 2.1 + PKCE connector flow, as Claude's custom-connector client performs it. */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import crypto from "node:crypto"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const MCP_URL = process.env.MCP_URL || "http://localhost:8790/mcp"
const ORIGIN = new URL(MCP_URL).origin
const S = JSON.parse(fs.readFileSync(process.env.SECRETS || "../backend/.seed-secrets.json", "utf8"))
const REDIRECT = "http://localhost:6274/oauth/callback"

async function authorize(credential) {
  const reg = await (await fetch(`${ORIGIN}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "OAuth flow test", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json()
  assert.ok(reg.client_id, JSON.stringify(reg))
  const verifier = crypto.randomBytes(32).toString("base64url")
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
  const state = crypto.randomBytes(8).toString("hex")
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state, scope: "sedra", resource: MCP_URL })
  const pageRes = await fetch(`${ORIGIN}/authorize?${q}`)
  assert.equal(pageRes.status, 200)
  assert.equal(pageRes.headers.get("x-frame-options"), "DENY")
  const html = await pageRes.text()
  const stateId = /name="s" value="([^"]+)"/.exec(html)[1]
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)[1]
  const post = await fetch(`${ORIGIN}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ state_id: stateId, csrf, token: credential }) })
  return { post, reg, verifier, state }
}

test("OAuth: wrong credential is refused, no code issued", async () => {
  const { post } = await authorize(`sdr_ai_000000000000_${"x".repeat(43)}`)
  assert.equal(post.status, 401)
})

test("OAuth: authorize -> code -> token -> MCP call; credential never reaches the client", async () => {
  const { post, reg, verifier, state } = await authorize(S.api_clients.operator.token)
  assert.equal(post.status, 302)
  const cb = new URL(post.headers.get("location"))
  assert.equal(cb.searchParams.get("state"), state)
  const tok = await (await fetch(`${ORIGIN}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: cb.searchParams.get("code"), redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: verifier, resource: MCP_URL }) })).json()
  assert.ok(tok.access_token && tok.refresh_token, JSON.stringify(tok))
  assert.ok(!JSON.stringify(tok).includes("fos_ai_"), "Foulad credential leaked to OAuth client")
  const client = new Client({ name: "oauth-test", version: "1" })
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit: { headers: { authorization: `Bearer ${tok.access_token}` } } }))
  const r = await client.callTool({ name: "platform_whoami", arguments: {} })
  assert.equal(r.structuredContent.data.actor_id, S.api_clients.operator.id)
  await client.close()
})

test("OAuth: authorization state is single-use", async () => {
  const reg = await (await fetch(`${ORIGIN}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "replay", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }) })).json()
  const verifier = crypto.randomBytes(32).toString("base64url")
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "s", resource: MCP_URL })
  const html = await (await fetch(`${ORIGIN}/authorize?${q}`)).text()
  const stateId = /name="s" value="([^"]+)"/.exec(html)[1]
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)[1]
  const body = new URLSearchParams({ state_id: stateId, csrf, token: S.api_clients.operator.token })
  const a = await fetch(`${ORIGIN}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body })
  const b = await fetch(`${ORIGIN}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body })
  assert.equal(a.status, 302)
  assert.equal(b.status, 400)
})
