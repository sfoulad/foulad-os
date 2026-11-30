/**
 * MCP sessions are bound to the credential that opened them (MCP-S-01), and a refresh that Sedra answers with any
 * 4xx except 429 is invalid_grant (MCP-S-12).
 *
 * Self-contained: a fake Sedra Core (two credentials, two businesses) and the real Worker under `wrangler dev`
 * (local workerd, local Durable Objects and KV persisted to a temp dir). No network, no secrets.
 * Ports: SESSION_TEST_PORT (default 12600) for the Worker and SESSION_TEST_PORT+1 for the fake Core.
 */
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { credentialHash, decodeAuth, encodeAuth, isSessionId, refreshDecision, sameHash } from "../src/session-binding.ts"

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const PORT = Number(process.env.SESSION_TEST_PORT || 12600)
const CORE_PORT = PORT + 1
const GW = `http://127.0.0.1:${PORT}`
const MCP = `${GW}/mcp`

/* ------------------------------------------------------------------ pure units */

test("refresh: every 4xx except 429 is invalid_grant; 429, 5xx and network errors are temporary", () => {
  for (const s of [400, 401, 403, 404, 405, 409, 410, 422]) assert.equal(refreshDecision(s), "invalid_grant", String(s))
  for (const s of [null, 429, 500, 502, 503]) assert.equal(refreshDecision(s), "temporarily_unavailable", String(s))
  for (const s of [200, 204]) assert.equal(refreshDecision(s), "ok", String(s))
})

test("auth context round-trips (including non-ASCII names); garbage decodes to null", async () => {
  const p = { apiToken: "sdr_ai_aaaaaaaaaaaa_" + "A".repeat(43), actorId: "apic_1", actorName: "متجر" }
  assert.deepEqual(decodeAuth(encodeAuth(p)), p)
  for (const v of [null, "", "%%%", btoa("{}"), btoa('{"apiToken":""}')]) assert.equal(decodeAuth(v), null, String(v))
  // FIPS 180-2 test vector. Credentials are random 256-bit-class tokens, not passwords: a fast digest is correct here.
  assert.equal(await credentialHash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  const h = await credentialHash(p.apiToken)
  assert.match(h, /^[0-9a-f]{64}$/)
  assert.ok(sameHash(h, h))
  assert.ok(!sameHash(h, h.replace(/.$/, h.endsWith("0") ? "1" : "0")))
  assert.ok(!sameHash(undefined, h) && !sameHash("", ""))
  assert.ok(isSessionId("a".repeat(64)) && !isSessionId("A".repeat(64)) && !isSessionId("../x") && !isSessionId(null))
})

/* ------------------------------------------------------------------ fake Sedra Core */

const A = "sdr_ai_aaaaaaaaaaaa_" + "A".repeat(43) // victim: business ten_victim
const B = "sdr_ai_bbbbbbbbbbbb_" + "B".repeat(43) // another valid credential: business ten_attacker
const A2 = "sdr_ai_cccccccccccc_" + "C".repeat(43) // A's person reconnects with a new credential
const actors = {
  [A]: { id: "apic_victim", name: "Victim connection", scopes: ["catalog:read"], memberships: { ten_victim: "viewer" } },
  [B]: { id: "apic_attacker", name: "Other connection", scopes: ["catalog:read"], memberships: { ten_attacker: "viewer" } },
  [A2]: { id: "apic_victim_2", name: "Victim reconnected", scopes: ["catalog:read"], memberships: { ten_victim: "viewer" } },
}
const cap = { name: "whoami.echo", title: "Echo", description: "echo", action: "read", scope: "catalog:read", min_role: "viewer", tenant_scoped: false, requires_approval: false, requires_idempotency_key: false, supports_dry_run: false, returns_untrusted_content: false, input_schema: { type: "object", properties: {} }, usable: true }
const core = { calls: [], revoked: new Set(), capabilitiesStatus: new Map() }
const coreServer = http.createServer((req, res) => {
  const tok = (req.headers.authorization ?? "").replace(/^Bearer /, "")
  const actor = core.revoked.has(tok) ? undefined : actors[tok]
  req.resume()
  req.on("end", () => {
    core.calls.push({ method: req.method, url: req.url, actor: actor?.id ?? null })
    res.setHeader("content-type", "application/json")
    if (req.url.startsWith("/sedra/app/")) { res.statusCode = 404; return res.end("{}") }
    const forced = core.capabilitiesStatus.get(tok)
    if (forced && req.url.endsWith("/agent/capabilities")) { res.statusCode = forced; return res.end(JSON.stringify({ ok: false, error: { code: "not_found" } })) }
    if (!actor) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, error: { code: "unauthenticated" } })) }
    if (req.url.endsWith("/agent/capabilities")) return res.end(JSON.stringify({ actor, capabilities: [cap] }))
    if (req.url.includes("/agent/invoke/")) return res.end(JSON.stringify({ ok: true, status: "success", data: { executed_as: actor.id } }))
    res.statusCode = 404
    res.end("{}")
  })
})
/** Calls Core received with this actor's credential since `mark`. */
const callsAs = (actorId, mark) => core.calls.slice(mark).filter((c) => c.actor === actorId)

/* ------------------------------------------------------------------ the Worker under wrangler dev */

const persist = fs.mkdtempSync(path.join(os.tmpdir(), "sedra-mcp-session-"))
let worker = null
async function startWorker() {
  const bin = path.join(APP, "node_modules", ".bin", "wrangler")
  worker = spawn(bin, ["dev", "--ip", "127.0.0.1", "--port", String(PORT), "--local-upstream", `127.0.0.1:${PORT}`, "--persist-to", persist, "--var", `FOULAD_API_URL:http://127.0.0.1:${CORE_PORT}`, "--var", `PUBLIC_URL:${GW}`, "--inspector-port", "0", "--show-interactive-dev-session=false", "--log-level", "warn"], {
    cwd: APP,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", NO_UPDATE_NOTIFIER: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let log = ""
  worker.stdout.on("data", (d) => (log += d))
  worker.stderr.on("data", (d) => (log += d))
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (worker.exitCode !== null) throw new Error(`wrangler dev exited:\n${log}`)
    const ok = await fetch(`${GW}/.well-known/oauth-authorization-server`).then((r) => r.ok).catch(() => false)
    if (ok) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`wrangler dev did not start:\n${log}`)
}
async function stopWorker() {
  if (!worker || worker.exitCode !== null) return
  const done = new Promise((r) => worker.once("exit", r))
  worker.kill("SIGTERM")
  await Promise.race([done, new Promise((r) => setTimeout(r, 10_000))])
  if (worker.exitCode === null) worker.kill("SIGKILL")
  worker = null
}

before(async () => {
  await new Promise((r) => coreServer.listen(CORE_PORT, "127.0.0.1", r))
  await startWorker()
})
after(async () => {
  await stopWorker()
  coreServer.close()
  fs.rmSync(persist, { recursive: true, force: true })
})

/* ------------------------------------------------------------------ MCP over Streamable HTTP */

const headers = (tok, sid) => ({ "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${tok}`, "mcp-protocol-version": "2025-06-18", ...(sid ? { "mcp-session-id": sid } : {}) })
async function rpc(tok, sid, msg, url = MCP) {
  const r = await fetch(url, { method: "POST", headers: headers(tok, sid), body: JSON.stringify(msg) })
  const t = await r.text()
  const line = t.split("\n").find((l) => l.startsWith("data:"))
  let body = t
  try { body = line ? JSON.parse(line.slice(5)) : JSON.parse(t) } catch {}
  return { status: r.status, sid: r.headers.get("mcp-session-id"), body }
}
let nextId = 1
async function open(tok, url = MCP) {
  const init = await rpc(tok, null, { jsonrpc: "2.0", id: nextId++, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "session-binding-test", version: "1" } } }, url)
  assert.equal(init.status, 200, JSON.stringify(init.body))
  assert.ok(init.sid)
  const n = await rpc(tok, init.sid, { jsonrpc: "2.0", method: "notifications/initialized" }, url)
  assert.equal(n.status, 202)
  return init.sid
}
const echo = (tok, sid, url = MCP) => rpc(tok, sid, { jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name: "whoami_echo", arguments: {} } }, url)
const executedAs = (r) => r.body?.result?.structuredContent?.data?.executed_as

test("another valid credential presenting a session id it did not open gets 404, and Core sees no call as the owner", async () => {
  const sid = await open(A)
  assert.equal(executedAs(await echo(A, sid)), "apic_victim")

  const mark = core.calls.length
  const x = await echo(B, sid)
  assert.equal(x.status, 404, JSON.stringify(x.body))
  assert.equal(x.body?.error?.message, "Session not found")
  const w = await rpc(B, sid, { jsonrpc: "2.0", id: nextId++, method: "resources/read", params: { uri: "sedra://whoami" } })
  assert.equal(w.status, 404)
  const l = await rpc(B, sid, { jsonrpc: "2.0", id: nextId++, method: "tools/list", params: {} })
  assert.equal(l.status, 404)
  // The standalone SSE stream and session termination are bound too (B can neither listen in nor end A's session).
  const g = await fetch(MCP, { method: "GET", headers: { ...headers(B, sid), accept: "text/event-stream" } })
  assert.equal(g.status, 404)
  await g.body?.cancel()
  const d = await fetch(MCP, { method: "DELETE", headers: headers(B, sid) })
  assert.equal(d.status, 404)
  assert.deepEqual(callsAs("apic_victim", mark), [], "Core must see no call made with the owner's credential")

  // A forged internal auth header from the client is ignored: the Worker always overwrites it.
  const forged = await fetch(MCP, { method: "POST", headers: { ...headers(B, sid), "x-sedra-mcp-auth": Buffer.from(JSON.stringify({ apiToken: A })).toString("base64") }, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name: "whoami_echo", arguments: {} } }) })
  assert.equal(forged.status, 404)
  await forged.body?.cancel()
  assert.deepEqual(callsAs("apic_victim", mark), [])

  // The owner's session is untouched.
  assert.equal(executedAs(await echo(A, sid)), "apic_victim")
})

test("the root endpoint enforces the same binding", async () => {
  const sid = await open(A, `${GW}/`)
  assert.equal(executedAs(await echo(A, sid, `${GW}/`)), "apic_victim")
  const mark = core.calls.length
  assert.equal((await echo(B, sid, `${GW}/`)).status, 404)
  assert.deepEqual(callsAs("apic_victim", mark), [])
})

test("after the session object restarts, the owner keeps working as itself and a different first caller cannot adopt it", async () => {
  const sid = await open(A)
  assert.equal(executedAs(await echo(A, sid)), "apic_victim")
  const other = await open(B)

  await stopWorker()
  await startWorker() // new workerd process: every Durable Object starts fresh from its persisted storage

  // The first request after the restart comes from B with A's session id.
  const mark = core.calls.length
  assert.equal((await echo(B, sid)).status, 404)
  assert.deepEqual(callsAs("apic_victim", mark), [])
  // A then continues in its session as A (not as whoever reached the restarted object first).
  const r = await echo(A, sid)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(executedAs(r), "apic_victim")
  // And B's own session still runs as B.
  assert.equal(executedAs(await echo(B, other)), "apic_attacker")
})

test("revoking the credential kills the session; a new credential cannot take it over", async () => {
  const sid = await open(A2)
  assert.equal(executedAs(await echo(A2, sid)), "apic_victim_2")
  core.revoked.add(A2)
  try {
    const r = await echo(A2, sid)
    assert.equal(r.status, 401)
    // Reconnecting with another credential gives a new session, never the old one.
    assert.equal((await echo(A, sid)).status, 404)
  } finally {
    core.revoked.delete(A2)
  }
})

/* ------------------------------------------------------------------ OAuth grant: binding and refresh */

const REDIRECT = "http://localhost:6274/oauth/callback"
async function oauthTokens(credential) {
  const reg = await (await fetch(`${GW}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Session binding test", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json()
  assert.ok(reg.client_id, JSON.stringify(reg))
  const verifier = crypto.randomBytes(32).toString("base64url")
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st", scope: "sedra", resource: MCP })
  const page = await fetch(`${GW}/authorize?${q}`)
  assert.equal(page.status, 200)
  const html = await page.text()
  const s = /name="s" value="([^"]+)"/.exec(html)[1]
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)[1]
  const post = await fetch(`${GW}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: GW }, body: new URLSearchParams({ state_id: s, csrf, token: credential }) })
  assert.equal(post.status, 302, await post.text())
  const code = new URL(post.headers.get("location")).searchParams.get("code")
  const tok = await (await fetch(`${GW}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: verifier, resource: MCP }) })).json()
  assert.ok(tok.access_token && tok.refresh_token, JSON.stringify(tok))
  return { ...tok, client_id: reg.client_id }
}
const refresh = (t) => fetch(`${GW}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.client_id, resource: MCP }) })

test("OAuth: another grant's access token cannot use a session opened by this grant", async () => {
  const ta = await oauthTokens(A)
  const tb = await oauthTokens(B)
  const sid = await open(ta.access_token)
  assert.equal(executedAs(await echo(ta.access_token, sid)), "apic_victim")
  const mark = core.calls.length
  assert.equal((await echo(tb.access_token, sid)).status, 404)
  assert.deepEqual(callsAs("apic_victim", mark), [])
  // The owner's refreshed access token (same grant, same Sedra credential) keeps the session.
  const r = await refresh(ta)
  assert.equal(r.status, 200)
  const fresh = await r.json()
  assert.equal(executedAs(await echo(fresh.access_token, sid)), "apic_victim")
})

test("OAuth: a refresh that Sedra answers with 404 is invalid_grant and revokes the grant", async () => {
  const t = await oauthTokens(A)
  const sid = await open(t.access_token)
  core.capabilitiesStatus.set(A, 404)
  try {
    const r = await refresh(t)
    const j = await r.json()
    assert.equal(r.status, 400, JSON.stringify(j))
    assert.equal(j.error, "invalid_grant")
    // The revoked grant's access token no longer reaches the session.
    assert.equal((await echo(t.access_token, sid)).status, 401)
  } finally {
    core.capabilitiesStatus.delete(A)
  }
})

test("OAuth: a refresh that Sedra answers with 429 is temporary and keeps the grant", async () => {
  const t = await oauthTokens(A)
  core.capabilitiesStatus.set(A, 429)
  try {
    const r = await refresh(t)
    const j = await r.json()
    assert.equal(j.error, "temporarily_unavailable", JSON.stringify(j))
  } finally {
    core.capabilitiesStatus.delete(A)
  }
  assert.equal((await refresh(t)).status, 200)
})
