/**
 * Production regression after #88 (acceptance run 46497127961, M6 and M7): the grant guard's KV reads around the
 * token endpoint made the OAuth library see a stale grant.
 *
 * Workers KV caches reads in each location: a get that misses fetches the value from central storage and keeps it
 * for at least 60 s (cacheTtl). A put or delete in the location drops the local copy, but central storage is updated
 * a moment later. A get in that moment fetches the OLD value from central storage and caches it again for 60 s. The
 * guard read `grant:<user>:<grant>` right after the library had written it, so the location kept the pre-exchange
 * grant (no refreshTokenId), and the library's next request there failed:
 *  - M6: the first refresh after the code exchange: invalid_grant "Invalid refresh token" (refresh_token_mismatch);
 *  - M7: an RFC 7009 revocation read the stale grant, revoked nothing, answered 200; the access token kept working.
 *
 * This test runs the real OAuth library (@cloudflare/workers-oauth-provider) behind the gateway's grant guard,
 * against a KV that behaves as above, and checks M6 and M7. It also checks the guard's other guarantees: a replayed
 * code and a revoked refresh token still release the Sedra connection, only for grants this gateway issued, and never
 * from a KV read of a key the library writes. Offline.
 */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createHash, randomBytes } from "node:crypto"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build } from "esbuild"

const here = path.dirname(fileURLToPath(import.meta.url))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grant-guard-kv-"))
const workersStub = { name: "workers-stub", setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare:workers", namespace: "stub" })); b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class WorkerEntrypoint {}", loader: "js" })) } }
await build({ stdin: { contents: 'export { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider"', resolveDir: path.join(here, "..") }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], plugins: [workersStub], outfile: path.join(dir, "oauth.mjs"), logLevel: "silent" })
for (const m of ["grant-guard", "claim"]) await build({ entryPoints: [path.join(here, `../src/${m}.ts`)], bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], plugins: [workersStub], outfile: path.join(dir, `${m}.mjs`), logLevel: "silent" })
const { OAuthAuthorizationServer } = await import(pathToFileURL(path.join(dir, "oauth.mjs")).href)
const guard = await import(pathToFileURL(path.join(dir, "grant-guard.mjs")).href)
const { AuthzClaim } = await import(pathToFileURL(path.join(dir, "claim.mjs")).href)

const ORIGIN = "https://mcp.sedra.one", MCP = `${ORIGIN}/mcp`, REDIRECT = "http://127.0.0.1:43123/callback"
const PROPAGATION_MS = 40, CACHE_TTL_MS = 60_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** Virtual clock: `advance` moves time forward (KV propagation, the 60 s cache, the object's due checks). */
let offset = 0
const realNow = Date.now
Date.now = () => realNow() + offset
const advance = (ms) => { offset += ms }
const b64u = (b) => Buffer.from(b).toString("base64url")

/**
 * Workers KV as seen from one location. Central storage applies a write PROPAGATION_MS after it is made; a get that
 * misses the local cache reads central storage as it is at that moment and caches the result for CACHE_TTL_MS; a
 * put or delete drops the local copy. `list` reads central storage and never touches the cache.
 */
function edgeKv() {
  const versions = new Map() // key -> [{ value, visibleAt }]
  const cache = new Map() // key -> { value, until }
  const reads = []
  const central = (k, now = Date.now()) => { const v = (versions.get(k) ?? []).filter((x) => x.visibleAt <= now).at(-1); return v ? v.value : null }
  const write = (k, value, opts) => {
    cache.delete(k)
    const expires = opts?.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : null
    versions.set(k, [...(versions.get(k) ?? []), { value: value === null ? null : { v: value, expires }, visibleAt: Date.now() + PROPAGATION_MS }])
  }
  const live = (x) => (x && (!x.expires || x.expires > Date.now()) ? x.v : null)
  return {
    reads,
    get: async (k, o) => {
      reads.push(k)
      let c = cache.get(k)
      if (!c || c.until <= Date.now()) { c = { value: central(k), until: Date.now() + CACHE_TTL_MS }; cache.set(k, c) }
      const v = live(c.value)
      if (v === null) return null
      return (typeof o === "string" ? o : o?.type) === "json" ? JSON.parse(v) : v
    },
    put: async (k, v, o) => write(k, String(v), o),
    delete: async (k) => write(k, null),
    list: async ({ prefix = "", cursor } = {}) => {
      const now = Date.now()
      const keys = [...versions.keys()].filter((k) => k.startsWith(prefix) && live(central(k, now)) !== null).sort().map((name) => ({ name }))
      return { keys, list_complete: true, cursor: undefined }
    },
  }
}
/** Durable Objects running the real AuthzClaim class; `runAlarms` fires every alarm that is due. */
function claimNamespace(envRef) {
  const objects = new Map()
  return {
    objects,
    idFromName: (n) => n,
    get: (id) => {
      if (!objects.has(id)) {
        const data = new Map()
        const o = { data, alarmAt: null, queue: Promise.resolve() }
        const storage = { get: async (k) => data.get(k), put: async (k, v) => { data.set(k, v) }, delete: async (k) => data.delete(k), deleteAll: async () => { data.clear(); o.alarmAt = null }, setAlarm: async (t) => { o.alarmAt = t } }
        o.obj = new AuthzClaim({ storage }, envRef())
        objects.set(id, o)
      }
      const o = objects.get(id)
      return { fetch: (u, init) => { const run = o.queue.then(() => o.obj.fetch(new Request(u, init))); o.queue = run.catch(() => {}); return run } }
    },
    runAlarms: async () => { for (const o of objects.values()) if (o.alarmAt !== null && o.alarmAt <= Date.now()) { o.alarmAt = null; await o.obj.alarm() } },
  }
}

const released = []
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith("/sedra/agent/connect/release")) { released.push(JSON.parse(init.body).id); return Response.json({ status: "revoked" }) }
  return Response.json({})
}

async function setup() {
  let env
  env = { OAUTH_KV: edgeKv(), AUTHZ_CLAIM: claimNamespace(() => env), FOULAD_API_URL: "https://api.sedra.test", MCP_GATEWAY_SHARED_SECRET: "g".repeat(40), PUBLIC_URL: ORIGIN }
  const server = new OAuthAuthorizationServer({
    issuer: ORIGIN, resources: [MCP, ORIGIN], defaultResource: MCP, legacyGrantResource: MCP,
    authorizeEndpoint: "/authorize", tokenEndpoint: "/token", clientRegistrationEndpoint: "/register", scopesSupported: ["sedra"],
    accessTokenTTL: 3600, refreshTokenTTL: 30 * 86400, tokenExchangeCallback: async () => undefined,
  })
  const later = []
  const ctx = { waitUntil: (p) => later.push(p), passThroughOnException() {} }
  /** The gateway's authorization-server route: the library behind the grant guard. */
  const as = async (req) => { const res = await guard.withGrantGuard(req, env, () => server.fetch(req, env, ctx), ctx); await Promise.all(later.splice(0)); return res }
  const reg = await (await as(new Request(`${ORIGIN}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "QA", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) }))).json()
  advance(PROPAGATION_MS * 3) // the person opens the sign-in page later
  return { env, server, as, clientId: reg.client_id }
}
/** Approve an authorization the way authorize.ts does (complete() then the guard's issued-grant marker). */
async function approve(s, userId = `apic_${randomBytes(4).toString("hex")}`) {
  const verifier = b64u(randomBytes(32)), challenge = b64u(createHash("sha256").update(verifier).digest())
  const api = s.server.getOAuthApi(s.env)
  const oauthReq = await api.parseAuthRequest(new Request(`${ORIGIN}/authorize?${new URLSearchParams({ response_type: "code", client_id: s.clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "st", scope: "sedra", resource: MCP })}`))
  const { redirectTo } = await api.completeAuthorization({ request: oauthReq, userId, metadata: { label: "QA" }, scope: ["sedra"], props: { apiToken: "sdr_ai_x", actorId: userId } })
  await guard.grantIssued?.(s.env, redirectTo)
  advance(PROPAGATION_MS * 3) // the assistant exchanges the code a moment later
  return { code: new URL(redirectTo).searchParams.get("code"), verifier, userId }
}
const tokenCall = (s, fields) => s.as(new Request(`${ORIGIN}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) }))
const exchange = async (s, a) => {
  const r = await tokenCall(s, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: s.clientId, code_verifier: a.verifier, resource: MCP })
  return { status: r.status, json: await r.json() }
}

test("M6: the first refresh right after the code exchange succeeds (no stale grant in the location)", async () => {
  released.length = 0
  const s = await setup()
  const a = await approve(s)
  const t = await exchange(s, a)
  assert.equal(t.status, 200, JSON.stringify(t.json))
  advance(PROPAGATION_MS * 3) // seconds later in production; well past propagation, well inside the 60 s cache
  const r1 = await tokenCall(s, { grant_type: "refresh_token", refresh_token: t.json.refresh_token, client_id: s.clientId, resource: MCP })
  const j = await r1.json()
  assert.equal(r1.status, 200, `refresh after exchange: ${JSON.stringify(j)}`)
  assert.notEqual(j.refresh_token, t.json.refresh_token)
  assert.deepEqual(released, [])
})

test("M7: an RFC 7009 revocation of the access token takes effect at once", async () => {
  released.length = 0
  const s = await setup()
  const t = await exchange(s, await approve(s))
  assert.equal(t.status, 200)
  advance(PROPAGATION_MS * 3)
  const r = await tokenCall(s, { token: t.json.access_token, client_id: s.clientId })
  assert.equal(r.status, 200)
  advance(PROPAGATION_MS * 3)
  assert.equal(await s.server.validateToken(MCP, t.json.access_token, s.env), null, "the revoked access token no longer validates")
  assert.deepEqual(released, [], "revoking an access token keeps the grant: nothing to release")
})

test("the guard never reads a grant or token key the library writes", async () => {
  const s = await setup()
  const a = await approve(s)
  s.env.OAUTH_KV.reads.length = 0
  const original = s.env.OAUTH_KV.get
  const libraryReads = new Set()
  // Reads made inside server.fetch are the library's; anything else under grant:/token: is the guard's.
  const as = async (req) => {
    let inLibrary = false
    const later = []
    const ctx = { waitUntil: (p) => later.push(p) }
    s.env.OAUTH_KV.get = async (k, o) => { if (!inLibrary && /^(grant|token):/.test(k)) libraryReads.add(`guard:${k}`); return original(k, o) }
    const res = await guard.withGrantGuard(req, s.env, async () => { inLibrary = true; try { return await s.server.fetch(req, s.env, ctx) } finally { inLibrary = false } }, ctx)
    await Promise.all(later)
    s.env.OAUTH_KV.get = original
    return res
  }
  const body = (f) => new Request(`${ORIGIN}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f) })
  const t = await (await as(body({ grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: s.clientId, code_verifier: a.verifier, resource: MCP }))).json()
  await as(body({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: s.clientId, resource: MCP }))
  await as(body({ token: t.access_token, client_id: s.clientId }))
  await as(body({ grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: s.clientId, code_verifier: a.verifier, resource: MCP }))
  assert.deepEqual([...libraryReads], [])
})

test("a refresh token revoked by the assistant is refused at once, and its Sedra connection is released after the check", async () => {
  released.length = 0
  const s = await setup()
  const a = await approve(s)
  const t = await exchange(s, a)
  advance(PROPAGATION_MS * 3)
  const r = await tokenCall(s, { token: t.json.refresh_token, token_type_hint: "refresh_token", client_id: s.clientId })
  assert.equal(r.status, 200)
  advance(PROPAGATION_MS * 3)
  const again = await tokenCall(s, { grant_type: "refresh_token", refresh_token: t.json.refresh_token, client_id: s.clientId, resource: MCP })
  assert.equal(again.status, 400, "a revoked grant is not visible again (no stale copy kept by the guard)")
  assert.deepEqual(released, [], "nothing before the check")
  advance(90_000)
  await s.env.AUTHZ_CLAIM.runAlarms()
  assert.deepEqual(released, [a.userId])
})

test("a replayed code: the library revokes the grant; the connection is released after the check", async () => {
  released.length = 0
  const s = await setup()
  const a = await approve(s)
  assert.equal((await exchange(s, a)).status, 200)
  advance(PROPAGATION_MS * 3)
  const replay = await exchange(s, a)
  assert.equal(replay.status, 400)
  assert.equal(replay.json.error, "invalid_grant")
  advance(90_000)
  await s.env.AUTHZ_CLAIM.runAlarms()
  assert.deepEqual(released, [a.userId])
})

test("never released on uncertainty: an unmarked grant, a grant that still exists, or a token naming someone else's grant", async () => {
  released.length = 0
  const s = await setup()
  // Issued before markers existed (not marked): its revocation releases nothing.
  const old = await approve(s)
  s.env.AUTHZ_CLAIM.objects.delete(`grant:${old.userId}:${old.code.split(":")[1]}`)
  const t = await exchange(s, old)
  advance(PROPAGATION_MS * 3)
  await tokenCall(s, { token: t.json.refresh_token, token_type_hint: "refresh_token", client_id: s.clientId })
  // A marked grant that still exists: an access token revoked (the grant stays), and a forged token naming it.
  const live = await approve(s)
  const lt = await exchange(s, live)
  advance(PROPAGATION_MS * 3)
  await tokenCall(s, { token: lt.json.access_token, client_id: s.clientId })
  const [u, g] = live.code.split(":")
  await tokenCall(s, { token: `${u}:${g}:forgedsecret`, client_id: s.clientId })
  await tokenCall(s, { grant_type: "refresh_token", refresh_token: `${u}:${g}:forgedsecret`, client_id: s.clientId, resource: MCP })
  advance(90_000)
  await s.env.AUTHZ_CLAIM.runAlarms()
  assert.deepEqual(released, [], "nothing released")
  const ok = await tokenCall(s, { grant_type: "refresh_token", refresh_token: lt.json.refresh_token, client_id: s.clientId, resource: MCP })
  assert.equal(ok.status, 200, "the live grant still works")
})
