/**
 * D15 QA mode (SEDRA_CUSTOMER_AUTH_V2=qa): one real Apple / Google web sign-in on a test business's private QA storefront while the
 * providers are still test_only (SEDRA_GOOGLE_PRODUCTION / SEDRA_APPLE_PRODUCTION unset).
 *  - GET /auth/providers offers apple/google only in a QA context, in qa mode, with status test_only (never off, never for a real business);
 *  - the OAuth state saved at start carries a server-side QA marker, set only when start ran in a QA context; the callback (no QA context
 *    of its own) reads it back, signs the person in as a QA identity, and the marker is single use and cannot be sent by a client.
 * Real route logic and real token verification against a local key; in-memory modules.
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
jest.mock("jwks-rsa", () => () => ({ getSigningKey: (_kid: string, cb: any) => cb(null, { getPublicKey: () => publicKey.export({ type: "spki", format: "pem" }) }) }))
jest.mock("../scope", () => ({ TenantScope: {} }))
const created = { customers: [] as any[] }
jest.mock("@medusajs/medusa/core-flows", () => ({
  createCustomersWorkflow: () => ({ run: async ({ input }: any) => ({ result: input.customersData.map((u: any) => { const row = { id: `cus_new_${created.customers.length + 1}`, ...u }; created.customers.push(row); return row }) }) }),
}))

import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { customerHasVerifiedContact, customerProviders, takeCompletionCode } from "../customer-auth"
import { runInQaContext } from "../customer-auth-v2"
import { finishOAuth, startOAuth } from "../customer-oauth"
import { QA_CUSTOMER_FLAG } from "../qa-auth"

const WEB = "159424665790-store.apps.googleusercontent.com"
const FLAG = "SEDRA_CUSTOMER_AUTH_V2"
const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string
const googleToken = (claims: Record<string, unknown>) => jwt.sign({ iss: "https://accounts.google.com", aud: WEB, azp: WEB, email_verified: true, ...claims }, pem, { algorithm: "RS256", keyid: "k", expiresIn: 300 })
const RETURN = "https://sedra.one/account/authorize?host=sedra.one%2Fqa-shop&challenge=x"

const GOOGLE_ENV = { NODE_ENV: "production", CUSTOMER_GOOGLE_CLIENT_ID: WEB, CUSTOMER_GOOGLE_CLIENT_SECRET: "secret", GOOGLE_AUDIENCES: WEB }
const APPLE_ENV = { CUSTOMER_APPLE_SERVICES_ID: "one.sedra.web", APPLE_AUDIENCES: "one.sedra.web" }
const BOTH = { ...GOOGLE_ENV, ...APPLE_ENV }

describe("GET /auth/providers: Apple and Google in the QA context while test_only", () => {
  const qa = { ...BOTH, [FLAG]: "qa" }
  const inQa = (env: any) => runInQaContext(true, () => customerProviders(env)) as any

  it("QA context, qa mode, status test_only: both are offered, flagged qa_test_only_providers; email stays off", () => {
    const p = inQa(qa)
    expect(p).toMatchObject({ apple: true, google: true, email: false, customer_auth_v2: true, qa_test_only_providers: true })
    expect(p.methods.apple).toMatchObject({ available: true, production: false, status: "test_only" })
    expect(p.methods.google).toMatchObject({ available: true, production: false, status: "test_only" })
  })
  it("a real store (no QA context) in qa mode answers exactly as with the switch off: nothing offered, no qa flag", () => {
    const off = customerProviders({ ...BOTH }) as any
    const real = customerProviders(qa) as any
    expect(real).toEqual(off)
    expect(runInQaContext(false, () => customerProviders(qa))).toEqual(off)
    expect(real).toMatchObject({ apple: false, google: false })
    expect(real.qa_test_only_providers).toBeUndefined()
  })
  it("status off (not configured) is never offered, even in a QA context", () => {
    expect(inQa({ ...GOOGLE_ENV, [FLAG]: "qa" })).toMatchObject({ google: true, apple: false })
    const none = inQa({ NODE_ENV: "production", [FLAG]: "qa" })
    expect(none).toMatchObject({ apple: false, google: false })
    expect(none.methods.google.status).toBe("off")
    expect(none.qa_test_only_providers).toBeUndefined()
    // Configured but the audience is not listed: off.
    expect(inQa({ ...GOOGLE_ENV, GOOGLE_AUDIENCES: "", [FLAG]: "qa" }).google).toBe(false)
  })
  it("production status is offered as ever and is not a QA exception", () => {
    const p = inQa({ ...qa, SEDRA_GOOGLE_PRODUCTION: "1" })
    expect(p).toMatchObject({ google: true, apple: true, qa_test_only_providers: true }) // apple is still test_only
    const both = inQa({ ...qa, SEDRA_GOOGLE_PRODUCTION: "1", SEDRA_APPLE_PRODUCTION: "1" })
    expect(both).toMatchObject({ google: true, apple: true })
    expect(both.qa_test_only_providers).toBeUndefined()
  })
  it("other modes: only qa mode has the exception (1 = ordinary D15, unset = off)", () => {
    for (const mode of ["1", "0", "true", "QA", undefined]) {
      const p = inQa({ ...BOTH, ...(mode === undefined ? {} : { [FLAG]: mode }) })
      expect(p).toMatchObject({ apple: false, google: false })
      expect(p.qa_test_only_providers).toBeUndefined()
    }
  })
})

/** A small world: Google only; an existing REAL account (cus_real, signed in with Google "g-real") and a real account holding an email. */
function world() {
  created.customers.length = 0
  const customers: any[] = [
    { id: "cus_real", email: "real@gmail.com", has_account: true, metadata: {} },
    { id: "cus_emailholder", email: "owner@gmail.com", has_account: true, metadata: {} },
    { id: "cus_qa", email: "qa@customers.sedra.invalid", has_account: true, metadata: { [QA_CUSTOMER_FLAG]: true } },
  ]
  const pis: any[] = [
    { id: "pi_real", provider: "sedra_google", entity_id: "g-real", auth_identity_id: "ai_real", customer_id: "cus_real", user_metadata: { email: "real@gmail.com", email_authoritative: true }, created_at: new Date() },
    { id: "pi_holder", provider: "sedra_email", entity_id: "owner@gmail.com", auth_identity_id: "ai_holder", customer_id: "cus_emailholder", user_metadata: {}, created_at: new Date() },
    { id: "pi_qa", provider: "sedra_google", entity_id: "g-qa", auth_identity_id: "ai_qa", customer_id: "cus_qa", user_metadata: { email: "qa@gmail.com", email_authoritative: true }, created_at: new Date() },
  ]
  const cache = new Map<string, any>()
  const updates: any[] = []
  const auth = {
    listProviderIdentities: async (f: any) => pis.filter((p) => p.provider === f.provider && p.entity_id === f.entity_id),
    retrieveAuthIdentity: async (id: string) => ({ id, app_metadata: { customer_id: pis.find((p) => p.auth_identity_id === id)?.customer_id } }),
    updateProviderIdentities: async () => undefined,
    createAuthIdentities: jest.fn(async (r: any) => { const id = `ai_${pis.length + 1}`; for (const p of r.provider_identities) pis.push({ id: `pi_${pis.length + 1}`, ...p, auth_identity_id: id, customer_id: r.app_metadata.customer_id, created_at: new Date() }); return { id } }),
  }
  const find = (id: string) => customers.find((c) => c.id === id) ?? created.customers.find((c) => c.id === id)
  const container = {
    resolve: (k: string) => ({
      [Modules.AUTH]: auth,
      [Modules.CUSTOMER]: {
        retrieveCustomer: async (id: string) => { const c = find(id); if (!c) throw new Error("not found"); return c },
        updateCustomers: async (id: string, data: any) => { updates.push({ id, data }); Object.assign(find(id), data) },
        listCustomers: async (f: any) => customers.filter((c: any) => Object.entries(f).every(([key, v]: [string, any]) => (v && typeof v === "object" && "$ilike" in v ? String(c[key]).toLowerCase() === String(v.$ilike).replace(/\\([\\%_])/g, "$1").toLowerCase() : c[key] === v))),
      },
      [Modules.CACHE]: { set: async (key: string, v: any) => { cache.set(key, JSON.parse(JSON.stringify(v))) }, get: async (key: string) => cache.get(key), invalidate: async (key: string) => { cache.delete(key) } },
      [ContainerRegistrationKeys.PG_CONNECTION]: { raw: async (sql: string, a: any[]) => {
        if (/sedra_proven_holder/.test(sql)) {
          const [except, e] = a
          const hit = pis.find((p) => p.customer_id !== except && ((p.provider === "sedra_email" && String(p.entity_id).toLowerCase() === e) || (String(p.user_metadata?.email ?? "").toLowerCase() === e && p.user_metadata?.email_authoritative === true)))
          return { rows: hit ? [{ customer_id: hit.customer_id }] : [] }
        }
        return { rows: pis.filter((p) => p.customer_id === a[0]) }
      } },
      [ContainerRegistrationKeys.CONFIG_MODULE]: { projectConfig: { http: { jwtSecret: "s".repeat(32), jwtExpiresIn: "1d" } } },
      [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async (r: any) => r },
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    } as any)[k],
  }
  const stateOf = (url: string) => cache.get(`sedra:cust:oauth:${new URL(url).searchParams.get("state")}`)
  return { container, pis, customers, updates, cache, find, stateOf }
}
type W = ReturnType<typeof world>

/** The browser follows the start URL, Google answers with a code, Core exchanges it for an ID token. `extra` are more callback parameters. */
async function callback(w: W, startUrl: string, sub: string, email: string, extra: Record<string, string> = {}) {
  const u = new URL(startUrl)
  const idToken = googleToken({ sub, email, nonce: u.searchParams.get("nonce") })
  const spy = jest.spyOn(global, "fetch" as any).mockResolvedValue({ json: async () => ({ id_token: idToken }) } as any)
  try { return await finishOAuth(w.container, "google", { code: "auth-code", state: u.searchParams.get("state")!, ...extra }) }
  finally { spy.mockRestore() }
}

const saved = { ...process.env }
beforeEach(() => { Object.assign(process.env, { ...GOOGLE_ENV, NODE_ENV: "test", [FLAG]: "qa", SEDRA_ACCOUNT_URL: "https://sedra.one/account", SEDRA_PUBLIC_API_URL: "https://api.sedra.one" }); delete process.env.SEDRA_GOOGLE_PRODUCTION })
afterAll(() => { process.env = saved })

describe("QA marker in the OAuth state", () => {
  it("round trip: start in a QA context marks the state; the callback (no QA context) signs in a QA identity and returns to the central account with a completion code", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    expect(w.stateOf(url)).toMatchObject({ provider: "google", return_to: RETURN, qa: true })
    const back = await callback(w, url, "g-owner", "owner.person@gmail.com")
    expect(back).toMatch(/^https:\/\/sedra\.one\/account\/signin\/complete\?code=sdr_cs_/)
    const done = await takeCompletionCode(w.container, new URL(back).searchParams.get("code")!)
    expect(done.return_to).toBe(RETURN)
    // A new account, a QA identity for good (checkout and bookings only at test businesses, qa-customer.ts); the Google method is recorded with a proven email.
    const mine = created.customers[0]
    expect(done.customer_id).toBe(mine.id)
    expect(w.find(mine.id).metadata[QA_CUSTOMER_FLAG]).toBe(true)
    expect(w.pis.find((p) => p.entity_id === "g-owner")).toMatchObject({ provider: "sedra_google", customer_id: mine.id, user_metadata: { email: "owner.person@gmail.com", email_authoritative: true } })
    expect(w.stateOf(url)).toBeUndefined()
    // Unchanged semantics (checkout-policy ownerContactVerified): a Google email that is authoritative for its address is a verified contact,
    // exactly as for a production sign-in. The QA flag, not the contact rule, confines this account to test businesses.
    expect(await customerHasVerifiedContact(w.container, mine.id)).toBe(true)
  })
  it("the state is single use: a replayed callback finds nothing", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    await callback(w, url, "g-owner", "owner.person@gmail.com")
    expect(await callback(w, url, "g-owner", "owner.person@gmail.com")).toMatch(/signin\?error=expired$/)
    expect(created.customers).toHaveLength(1)
  })
  it("start outside a QA context (a real store, a direct browser visit) saves no marker, and the sign-in is not a QA identity", async () => {
    const w = world()
    const url = await startOAuth(w.container, "google", RETURN)
    expect(w.stateOf(url)).toEqual({ provider: "google", return_to: RETURN, nonce: expect.any(String) })
    expect(w.stateOf(url).qa).toBeUndefined()
    expect(runInQaContext(false, () => 1)).toBe(1)
    const url2 = await runInQaContext(false, () => startOAuth(w.container, "google", RETURN))
    expect(w.stateOf(url2).qa).toBeUndefined()
    await callback(w, url, "g-plain", "plain.person@gmail.com")
    expect(w.find(created.customers[0].id).metadata[QA_CUSTOMER_FLAG]).toBeUndefined()
  })
  it("no marker outside qa mode, nor in link mode", async () => {
    const w = world()
    process.env[FLAG] = "1"
    expect(w.stateOf(await runInQaContext(true, () => startOAuth(w.container, "google", RETURN)))?.qa).toBeUndefined()
    delete process.env[FLAG]
    expect(w.stateOf(await runInQaContext(true, () => startOAuth(w.container, "google", RETURN)))?.qa).toBeUndefined()
    process.env[FLAG] = "qa"
    const link = await runInQaContext(true, () => startOAuth(w.container, "google", null, { customer_id: "cus_real", binding_hash: "b".repeat(64) }))
    expect(w.stateOf(link).qa).toBeUndefined()
  })
  it("a client cannot inject the marker: not through start parameters, not through callback parameters, not through a forged state", async () => {
    const w = world()
    // start takes only return_to; a QA-looking return_to or a qa parameter on it changes nothing.
    const url = await startOAuth(w.container, "google", `${RETURN}&qa=1&qa=true`)
    expect(w.stateOf(url).qa).toBeUndefined()
    // Extra callback parameters (qa, test_only, user-supplied state fields) are ignored: the state saved at start decides.
    await callback(w, url, "g-plain", "plain.person@gmail.com", { qa: "1", qa_marker: "true", test_only: "1" } as any)
    expect(w.find(created.customers[0].id).metadata[QA_CUSTOMER_FLAG]).toBeUndefined()
    // A state id nobody saved (even one shaped like a marked state) is expired.
    expect(await finishOAuth(w.container, "google", { code: "c", state: JSON.stringify({ provider: "google", qa: true, nonce: "n" }) })).toMatch(/error=expired$/)
    expect(await finishOAuth(w.container, "google", { code: "c", state: "qa" })).toMatch(/error=expired$/)
    // A provider mismatch never uses the state (and consumes it).
    const url3 = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    expect(await finishOAuth(w.container, "apple", { code: "c", state: new URL(url3).searchParams.get("state")! })).toMatch(/error=expired$/)
  })
  it("if qa mode is switched off between start and callback, the marked flow expires (nothing is signed in)", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    process.env[FLAG] = "1"
    expect(await callback(w, url, "g-owner", "owner.person@gmail.com")).toMatch(/signin\?error=expired$/)
    expect(created.customers).toHaveLength(0)
  })
})

describe("QA sign-in never touches a real account", () => {
  it("a Google identity that already belongs to a real (unmarked) account is refused and not marked", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    expect(await callback(w, url, "g-real", "real@gmail.com")).toMatch(/signin\?error=qa_real_account$/)
    expect(w.find("cus_real").metadata[QA_CUSTOMER_FLAG]).toBeUndefined()
    expect(w.updates).toHaveLength(0)
    expect(created.customers).toHaveLength(0)
  })
  it("an identity of an existing QA account signs in to that account again", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    const back = await callback(w, url, "g-qa", "qa@gmail.com")
    expect((await takeCompletionCode(w.container, new URL(back).searchParams.get("code")!)).customer_id).toBe("cus_qa")
    expect(created.customers).toHaveLength(0)
  })
  it("a verified email that matches a real account's email is not joined (D15: own account), the real account stays unmarked", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    const back = await callback(w, url, "g-new", "real@gmail.com")
    const done = await takeCompletionCode(w.container, new URL(back).searchParams.get("code")!)
    expect(done.customer_id).not.toBe("cus_real")
    expect(w.find(done.customer_id).metadata[QA_CUSTOMER_FLAG]).toBe(true)
    expect(w.find("cus_real").metadata[QA_CUSTOMER_FLAG]).toBeUndefined()
    expect(w.pis.filter((p) => p.customer_id === "cus_real")).toHaveLength(1)
  })
  it("an address another account holds as a proven method is not joined either", async () => {
    const w = world()
    const url = await runInQaContext(true, () => startOAuth(w.container, "google", RETURN))
    const done = await takeCompletionCode(w.container, new URL(await callback(w, url, "g-new2", "owner@gmail.com")).searchParams.get("code")!)
    expect(done.customer_id).not.toBe("cus_emailholder")
    expect(w.find("cus_emailholder").metadata[QA_CUSTOMER_FLAG]).toBeUndefined()
  })
})
