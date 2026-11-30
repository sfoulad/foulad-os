/**
 * Google account linking: the verified `sub` is the identity; an email links a NEW Google identity to an EXISTING
 * account only when Google is authoritative for it (Gmail, or Workspace with `hd` equal to the email's domain), per
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token. Everything else links from inside a
 * signed-in session (POST /sedra/app/me/identities/google/link), which is audited.
 *
 * Runs the real route handlers (POST /sedra/app/auth/google, POST /sedra/app/me/identities/google/link,
 * POST /sedra/customer/auth/id-token) and real token verification against a local signing key, with in-memory modules.
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
jest.mock("jwks-rsa", () => () => ({ getSigningKey: (_kid: string, cb: any) => cb(null, { getPublicKey: () => publicKey.export({ type: "spki", format: "pem" }) }) }))
jest.mock("../scope", () => ({ TenantScope: {} }))
jest.mock("../media-library", () => ({ ingestImage: jest.fn() }))
jest.mock("../actor", () => ({ actorFromUser: jest.fn(async (_c: any, id: string) => ({ type: "user", id, scopes: "*", platformAdmin: false, memberships: {}, vendorScopes: {} })) }))
const created = { users: [] as any[], customers: [] as any[] }
jest.mock("@medusajs/medusa/core-flows", () => ({
  createUsersWorkflow: () => ({ run: async ({ input }: any) => ({ result: input.users.map((u: any) => { const row = { id: `user_new_${created.users.length + 1}`, ...u }; created.users.push(row); return row }) }) }),
  createCustomersWorkflow: () => ({ run: async ({ input }: any) => ({ result: input.customersData.map((u: any) => { const row = { id: `cus_new_${created.customers.length + 1}`, ...u }; created.customers.push(row); return row }) }) }),
  updateUsersWorkflow: () => ({ run: async () => ({}) }),
}))

import { APP_ACCESS_MODULE } from "../../../modules/app-access"
import { TENANT_MODULE } from "../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { googleEmailAuthoritative } from "../app-auth"
import { POST as googleSignIn } from "../../../api/foulad/app/auth/google/route"
import { POST as linkRoute } from "../../../api/foulad/app/me/identities/[provider]/link/route"
import { POST as customerIdToken } from "../../../api/foulad/customer/auth/id-token/route"

const IOS = "159424665790-ios.apps.googleusercontent.com"
const WEB = "159424665790-web.apps.googleusercontent.com"
const NONCE = "bound-nonce-0123456789"
const sign = (claims: Record<string, unknown>) => jwt.sign({ iss: "https://accounts.google.com", aud: IOS, azp: IOS, email_verified: true, ...claims }, privateKey.export({ type: "pkcs8", format: "pem" }) as string, { algorithm: "RS256", keyid: "k1", expiresIn: 300 })
const webToken = (claims: Record<string, unknown>) => sign({ aud: WEB, azp: WEB, nonce: crypto.createHash("sha256").update(NONCE).digest("hex"), ...claims })

const match = (row: any, f: Record<string, any>) => Object.entries(f).every(([k, v]) => row[k] === v)
function world(opts: { users?: any[]; identities?: any[]; admins?: string[]; customers?: any[]; providerIdentities?: any[] } = {}) {
  created.users.length = 0; created.customers.length = 0
  const users = [...(opts.users ?? [])]
  const identities = [...(opts.identities ?? [])]
  const sessions: any[] = []
  const auditLogs: any[] = []
  const customers = [...(opts.customers ?? [])]
  const providerIdentities = [...(opts.providerIdentities ?? [])]
  const authIdentities: any[] = []
  const access = {
    listAppIdentities: async (f: any) => identities.filter((i) => match(i, f)),
    createAppIdentities: jest.fn(async (r: any) => { const row = { id: `idn_${identities.length + 1}`, created_at: new Date(), ...r }; identities.push(row); return row }),
    updateAppIdentities: async (r: any) => Object.assign(identities.find((i) => i.id === r.id), r),
    listInvitations: async () => [],
    createAppSessions: async (r: any) => { const row = { id: `ses_${sessions.length + 1}`, created_at: new Date(), revoked_at: null, ...r }; sessions.push(row); return row },
    listAppSessions: async (f: any) => sessions.filter((s) => match(s, f)),
  }
  const tenants = { listPlatformAdmins: async (f: any) => (opts.admins ?? []).filter((u) => u === f.user_id).map((u) => ({ user_id: u })), createPlatformAdmins: jest.fn() }
  const userSvc = { listUsers: async (f: any) => [...users, ...created.users].filter((u) => match(u, f)) }
  const auth = {
    listProviderIdentities: async (f: any) => providerIdentities.filter((p) => p.provider === f.provider && p.entity_id === f.entity_id),
    retrieveAuthIdentity: async (id: string) => authIdentities.find((a) => a.id === id) ?? { id, app_metadata: { customer_id: providerIdentities.find((p) => p.auth_identity_id === id)?.customer_id } },
    createAuthIdentities: jest.fn(async (r: any) => { const a = { id: `authid_${authIdentities.length + 1}`, ...r }; authIdentities.push(a); for (const p of r.provider_identities) providerIdentities.push({ ...p, auth_identity_id: a.id, customer_id: r.app_metadata.customer_id }); return a }),
  }
  const customerSvc = { listCustomers: async (f: any) => customers.filter((c) => match(c, f)) }
  const config = { projectConfig: { http: { jwtSecret: "s".repeat(32), jwtExpiresIn: "1d" } } }
  const container = {
    resolve: (k: string) => ({
      [APP_ACCESS_MODULE]: access, [TENANT_MODULE]: tenants, [Modules.USER]: userSvc, [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async (r: any) => { auditLogs.push(r); return r } },
      [Modules.AUTH]: auth, [Modules.CUSTOMER]: customerSvc, [ContainerRegistrationKeys.CONFIG_MODULE]: config, logger: console,
    } as any)[k],
  }
  return { container, users, identities, sessions, auditLogs, access, auth, providerIdentities }
}

let seq = 0
async function call(handler: any, container: any, body: any, extra: Record<string, any> = {}) {
  const req: any = { scope: container, body, headers: { "x-forwarded-for": `10.0.${++seq % 250}.1`, ...(extra.headers ?? {}) }, path: `/t/${seq}`, params: extra.params ?? {}, query: {}, socket: {} }
  const res: any = { statusCode: 200, headers: {}, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this }, setHeader(k: string, v: string) { this.headers[k] = v } }
  await handler(req, res)
  return res
}
const signIn = (container: any, id_token: string, nonce?: string) => call(googleSignIn, container, { id_token, ...(nonce ? { nonce } : {}), device_name: "test" })

const saved = { ...process.env }
beforeAll(() => {
  process.env.GOOGLE_AUDIENCES = `${IOS},${WEB}`
  process.env.GOOGLE_WEB_AUDIENCES = WEB
  process.env.APP_JWT_SECRET = "a".repeat(64)
  delete process.env.FOULAD_SUPERADMIN_EMAILS
})
afterAll(() => { process.env = saved })

describe("googleEmailAuthoritative (Google's rule, plus hd must equal the email domain)", () => {
  it("Gmail and Googlemail addresses, when verified", () => {
    expect(googleEmailAuthoritative("a@gmail.com", true, undefined)).toBe(true)
    expect(googleEmailAuthoritative("a@googlemail.com", true, undefined)).toBe(true)
    expect(googleEmailAuthoritative("a@gmail.com", false, undefined)).toBe(false)
  })
  it("Workspace only with hd equal to the email's domain", () => {
    expect(googleEmailAuthoritative("a@shop.bh", true, "shop.bh")).toBe(true)
    expect(googleEmailAuthoritative("a@shop.bh", true, "SHOP.BH")).toBe(true)
    expect(googleEmailAuthoritative("a@shop.bh", true, "other.bh")).toBe(false)
    expect(googleEmailAuthoritative("a@shop.bh", false, "shop.bh")).toBe(false)
  })
  it("never a third-party address without hd, nor a missing email", () => {
    expect(googleEmailAuthoritative("a@outlook.com", true, undefined)).toBe(false)
    expect(googleEmailAuthoritative("a@gmail.com.evil.bh", true, undefined)).toBe(false)
    expect(googleEmailAuthoritative(null, true, undefined)).toBe(false)
  })
})

describe("POST /sedra/app/auth/google: linking a NEW Google sub to an EXISTING account", () => {
  it("Gmail: links to the existing account (no new user)", async () => {
    const w = world({ users: [{ id: "u_owner", email: "owner@gmail.com" }] })
    const r = await signIn(w.container, sign({ sub: "g-1", email: "owner@gmail.com" }))
    expect(r.statusCode).toBe(200)
    expect(r.body.access_token).toBeTruthy()
    expect(created.users).toHaveLength(0)
    expect(w.identities).toEqual([expect.objectContaining({ provider: "google", subject: "g-1", user_id: "u_owner" })])
  })
  it("Workspace with hd equal to the domain: links", async () => {
    const w = world({ users: [{ id: "u_ws", email: "sara@shop.bh" }] })
    const r = await signIn(w.container, sign({ sub: "g-2", email: "sara@shop.bh", hd: "shop.bh" }))
    expect(r.statusCode).toBe(200)
    expect(w.identities[0]).toMatchObject({ subject: "g-2", user_id: "u_ws" })
    expect(created.users).toHaveLength(0)
  })
  it("Workspace with a mismatched hd: 409 link_required, nothing created", async () => {
    const w = world({ users: [{ id: "u_ws", email: "sara@shop.bh" }] })
    const r = await signIn(w.container, sign({ sub: "g-3", email: "sara@shop.bh", hd: "other.bh" }))
    expect(r.statusCode).toBe(409)
    expect(r.body.error).toMatchObject({ code: "conflict", details: { reason: "link_required", cause: "email_not_authoritative", provider: "google" } })
    expect(w.identities).toHaveLength(0)
    expect(created.users).toHaveLength(0)
    expect(w.sessions).toHaveLength(0)
  })
  it("a non-authoritative domain with an existing account: 409 link_required with en/ar messages; no account, identity or session", async () => {
    const w = world({ users: [{ id: "u_out", email: "ali@outlook.com" }] })
    const r = await signIn(w.container, sign({ sub: "g-4", email: "ali@outlook.com" }))
    expect(r.statusCode).toBe(409)
    expect(r.body.error.details).toEqual({ reason: "link_required", cause: "email_not_authoritative", provider: "google" })
    // The MCP gateway shows error.message; the apps show user_message (en/ar).
    expect(r.body.error.message).toBe("A Sedra account already uses this email. Sign in with your usual method, then add Google from Account settings.")
    expect(r.body.error.user_message.en).toBe(r.body.error.message)
    expect(r.body.error.user_message.ar).toMatch(/سدرة/)
    expect(r.body.error.message).not.toMatch(/outlook/)
    expect(w.identities).toHaveLength(0)
    expect(created.users).toHaveLength(0)
    expect(w.sessions).toHaveLength(0)
  })
  it("a non-authoritative domain with NO existing account: creates a new account as today", async () => {
    const w = world()
    const r = await signIn(w.container, sign({ sub: "g-5", email: "new@outlook.com", name: "New Person" }))
    expect(r.statusCode).toBe(200)
    expect(created.users).toEqual([expect.objectContaining({ email: "new@outlook.com", first_name: "New", last_name: "Person" })])
    expect(w.identities[0]).toMatchObject({ subject: "g-5", user_id: created.users[0].id })
  })
  it("a known sub signs in to its own user whatever the email now says (even a non-authoritative one owned by another account)", async () => {
    const w = world({ users: [{ id: "u_me", email: "me@gmail.com" }, { id: "u_other", email: "changed@outlook.com" }], identities: [{ id: "idn_1", provider: "google", subject: "g-6", user_id: "u_me", email: "me@gmail.com" }] })
    const r = await signIn(w.container, sign({ sub: "g-6", email: "changed@outlook.com" }))
    expect(r.statusCode).toBe(200)
    expect(w.sessions[0]).toMatchObject({ user_id: "u_me", provider: "google" })
    expect(w.identities).toHaveLength(1)
    expect(created.users).toHaveLength(0)
  })
  it("a platform administrator is never auto-linked, even from Gmail (unchanged)", async () => {
    const w = world({ users: [{ id: "u_admin", email: "boss@gmail.com" }], admins: ["u_admin"] })
    const r = await signIn(w.container, sign({ sub: "g-7", email: "boss@gmail.com" }))
    expect(r.statusCode).toBe(409)
    expect(r.body.error.details).toEqual({ reason: "link_required" })
    expect(w.identities).toHaveLength(0)
  })
  it("an unverified email never links (unchanged): a separate account with a placeholder address", async () => {
    const w = world({ users: [{ id: "u_owner", email: "owner@gmail.com" }] })
    const r = await signIn(w.container, sign({ sub: "g-8", email: "owner@gmail.com", email_verified: false }))
    expect(r.statusCode).toBe(200)
    expect(w.identities[0].user_id).not.toBe("u_owner")
    expect(created.users[0].email).toMatch(/@users\.sedra\.invalid$/)
  })
  it("iOS and web audiences follow the same policy", async () => {
    for (const [label, token, nonce] of [["ios", sign({ sub: "g-9", email: "ali@outlook.com" }), undefined], ["web", webToken({ sub: "g-9", email: "ali@outlook.com" }), NONCE]] as const) {
      const w = world({ users: [{ id: "u_out", email: "ali@outlook.com" }] })
      const r = await signIn(w.container, token, nonce)
      expect([label, r.statusCode, r.body.error?.details?.cause]).toEqual([label, 409, "email_not_authoritative"])
    }
    for (const [label, token, nonce] of [["ios", sign({ sub: "g-10", email: "x@gmail.com" }), undefined], ["web", webToken({ sub: "g-10", email: "x@gmail.com" }), NONCE]] as const) {
      const w = world({ users: [{ id: "u_x", email: "x@gmail.com" }] })
      const r = await signIn(w.container, token, nonce)
      expect([label, r.statusCode, w.identities[0]?.user_id]).toEqual([label, 200, "u_x"])
    }
  })
})

describe("POST /sedra/app/me/identities/google/link: linking from an authenticated session", () => {
  it("links a non-authoritative Google account to the signed-in user, audited, and it then signs in", async () => {
    const w = world({ users: [{ id: "u_out", email: "ali@outlook.com" }], identities: [{ id: "idn_apple", provider: "apple", subject: "a-1", user_id: "u_out" }] })
    const session = await w.access.createAppSessions({ user_id: "u_out", provider: "apple" })
    const bearer = jwt.sign({ sub: "u_out", sid: session.id, typ: "foulad_app" }, process.env.APP_JWT_SECRET!, { algorithm: "HS256", issuer: "foulad-os", audience: "foulad-app", expiresIn: 60 })
    const token = sign({ sub: "g-11", email: "ali@outlook.com" })
    const r = await call(linkRoute, w.container, { id_token: token }, { params: { provider: "google" }, headers: { authorization: `Bearer ${bearer}` } })
    expect(r.statusCode).toBe(200)
    expect(r.body).toMatchObject({ already_linked: false, identity: { provider: "google", email: "ali@outlook.com" } })
    expect(w.identities.find((i) => i.subject === "g-11")).toMatchObject({ user_id: "u_out" })
    expect(w.auditLogs).toEqual([expect.objectContaining({ capability: "me.identities.link", actor_id: "u_out", action_class: "sensitive" })])
    expect(created.users).toHaveLength(0)
    // Now the same Google account signs straight in to that user.
    const again = await signIn(w.container, token)
    expect(again.statusCode).toBe(200)
    expect(w.sessions.at(-1)).toMatchObject({ user_id: "u_out", provider: "google" })
  })
  it("refuses (and audits) a Google account already linked to another user", async () => {
    const w = world({ users: [{ id: "u_a", email: "a@outlook.com" }], identities: [{ id: "idn_x", provider: "google", subject: "g-12", user_id: "u_b" }] })
    const session = await w.access.createAppSessions({ user_id: "u_a", provider: "apple" })
    const bearer = jwt.sign({ sub: "u_a", sid: session.id, typ: "foulad_app" }, process.env.APP_JWT_SECRET!, { algorithm: "HS256", issuer: "foulad-os", audience: "foulad-app", expiresIn: 60 })
    const r = await call(linkRoute, w.container, { id_token: sign({ sub: "g-12", email: "a@outlook.com" }) }, { params: { provider: "google" }, headers: { authorization: `Bearer ${bearer}` } })
    expect(r.statusCode).toBe(409)
    expect(r.body.error.details).toEqual({ reason: "identity_in_use" })
    expect(w.auditLogs).toEqual([expect.objectContaining({ capability: "me.identities.link_refused" })])
  })
})

describe("POST /sedra/customer/auth/id-token (shopper accounts): the same policy", () => {
  it("Gmail links to the registered customer", async () => {
    const w = world({ customers: [{ id: "cus_1", email: "shopper@gmail.com", has_account: true }] })
    const r = await call(customerIdToken, w.container, { provider: "google", id_token: sign({ sub: "g-20", email: "shopper@gmail.com" }) })
    expect(r.statusCode).toBe(200)
    expect(r.body.customer_id).toBe("cus_1")
    expect(created.customers).toHaveLength(0)
  })
  it("a non-authoritative email with a registered customer: 409 link_required, no customer or sign-in method created", async () => {
    const w = world({ customers: [{ id: "cus_2", email: "shopper@outlook.com", has_account: true }] })
    const r = await call(customerIdToken, w.container, { provider: "google", id_token: sign({ sub: "g-21", email: "shopper@outlook.com" }) })
    expect(r.statusCode).toBe(409)
    expect(r.body.error.details).toEqual({ reason: "link_required", cause: "email_not_authoritative", provider: "google" })
    expect(r.body.error.user_message.ar).toMatch(/سدرة/)
    expect(created.customers).toHaveLength(0)
    expect(w.auth.createAuthIdentities).not.toHaveBeenCalled()
  })
  it("a non-authoritative email without a registered customer: new customer as today", async () => {
    const w = world()
    const r = await call(customerIdToken, w.container, { provider: "google", id_token: sign({ sub: "g-22", email: "new@outlook.com" }) })
    expect(r.statusCode).toBe(200)
    expect(created.customers).toEqual([expect.objectContaining({ email: "new@outlook.com", has_account: true })])
  })
  it("a known sub signs in to its customer whatever the email", async () => {
    const w = world({ customers: [{ id: "cus_3", email: "other@outlook.com", has_account: true }], providerIdentities: [{ provider: "sedra_google", entity_id: "g-23", auth_identity_id: "authid_x", customer_id: "cus_9" }] })
    const r = await call(customerIdToken, w.container, { provider: "google", id_token: sign({ sub: "g-23", email: "other@outlook.com" }) })
    expect(r.statusCode).toBe(200)
    expect(r.body.customer_id).toBe("cus_9")
  })
})
