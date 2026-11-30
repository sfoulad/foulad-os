/**
 * Support-led email recovery for shopper accounts (ADR 0017): the claimant's fresh proof, a platform administrator in
 * a signed-in app session, field changes, revocation of the holder's sessions, audit. Real route handlers, in-memory
 * modules.
 */
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

jest.mock("../scope", () => ({ TenantScope: {} }))
const mockActor = { platformAdmin: true }
jest.mock("../actor", () => ({ actorFromUser: jest.fn(async (_c: any, id: string) => ({ type: "user", id, scopes: "*", platformAdmin: mockActor.platformAdmin, memberships: {}, vendorScopes: {} })) }))

import { APP_ACCESS_MODULE } from "../../../modules/app-access"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { hash12 } from "../account-recovery"
import { POST as proofRoute } from "../../../api/foulad/customer/account/email-recovery/proof/route"
import { POST as recoverRoute } from "../../../api/foulad/app/admin/customers/email-recovery/route"
import { GET as methodsRoute } from "../../../api/foulad/customer/account/sign-in-methods/route"

const EMAIL = "victim@gmail.com"
const now = () => Math.floor(Date.now() / 1000)

function world() {
  const customers: any[] = [
    { id: "cus_holder", email: EMAIL, has_account: true, first_name: "Squat", phone: "+97333000000", metadata: { note: "kept" } },
    { id: "cus_claim", email: "sedra_google.abc@customers.sedra.invalid", has_account: true, metadata: { sedra_email_conflict: true } },
  ]
  const methods: any[] = [
    { id: "pi_h", provider: "emailpass", entity_id: EMAIL, user_metadata: {}, auth_identity_id: "ai_h", customer_id: "cus_holder" },
    { id: "pi_c", provider: "sedra_google", entity_id: "g-1", user_metadata: { email: EMAIL, email_verified: true, email_authoritative: true }, auth_identity_id: "ai_c", customer_id: "cus_claim" },
  ]
  const auditLogs: any[] = []
  const sessions: any[] = [{ id: "ses_admin", user_id: "u_admin", provider: "google", created_at: new Date(), revoked_at: null }]
  const raw = async (_sql: string, args: any[]) => ({ rows: methods.filter((m) => m.customer_id === args[0]) })
  const ilike = (v: any, x: string) => (v && typeof v === "object" && "$ilike" in v ? String(x).toLowerCase() === String(v.$ilike).replace(/\\([\\%_])/g, "$1").toLowerCase() : x === v)
  const customerSvc = {
    listCustomers: async (f: any) => customers.filter((c) => Object.entries(f).every(([k, v]) => ilike(v, c[k]))),
    updateCustomers: jest.fn(async (id: string, u: any) => Object.assign(customers.find((c) => c.id === id), u)),
  }
  const auth = {
    deleteAuthIdentities: jest.fn(async (ids: string[]) => { for (const id of ids) for (let i = methods.length - 1; i >= 0; i--) if (methods[i].auth_identity_id === id) methods.splice(i, 1) }),
    deleteProviderIdentities: jest.fn(async (ids: string[]) => { for (const id of ids) methods.splice(methods.findIndex((m) => m.id === id), 1) }),
  }
  const container = {
    resolve: (k: string) => ({
      [Modules.CUSTOMER]: customerSvc, [Modules.AUTH]: auth, [ContainerRegistrationKeys.PG_CONNECTION]: { raw },
      [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async (r: any) => { auditLogs.push(r); return r } },
      [APP_ACCESS_MODULE]: { listAppSessions: async (f: any) => sessions.filter((s) => s.id === f.id) },
      logger: { info: jest.fn(), error: jest.fn() },
    } as any)[k],
  }
  return { container, customers, methods, auditLogs, auth }
}

let seq = 0
async function call(handler: any, container: any, body: any, headers: Record<string, string>, auth_context?: any) {
  const req: any = { scope: container, body, headers: { "x-forwarded-for": `10.9.${++seq % 250}.1`, ...headers }, path: `/r/${seq}`, params: {}, query: {}, socket: {}, auth_context }
  const res: any = { statusCode: 200, setHeader() {}, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this } }
  await handler(req, res)
  return res
}
const customerToken = (customerId: string, provider: string, authIdentity: string, authTime = now()) =>
  `Bearer ${jwt.sign({ actor_id: customerId, actor_type: "customer", auth_identity_id: authIdentity, auth_provider: provider, auth_time: authTime }, "s".repeat(32))}`
const adminToken = () => `Bearer ${jwt.sign({ sub: "u_admin", sid: "ses_admin", typ: "foulad_app" }, process.env.APP_JWT_SECRET!, { algorithm: "HS256", issuer: "foulad-os", audience: "foulad-app", expiresIn: 60 })}`
const claimantProof = (w: ReturnType<typeof world>, authTime = now()) =>
  call(proofRoute, w.container, {}, { authorization: customerToken("cus_claim", "sedra_google", "ai_c", authTime) }, { actor_type: "customer", actor_id: "cus_claim", auth_identity_id: "ai_c" })

const saved = { ...process.env }
beforeAll(() => { process.env.APP_JWT_SECRET = "a".repeat(64); process.env.NODE_ENV = "test" })
afterAll(() => { process.env = saved })
beforeEach(() => { mockActor.platformAdmin = true })

describe("support-led email recovery", () => {
  it("moves the address: claimant gets it, holder gets a placeholder and keeps everything else; holder's method and sessions revoked; audited with hashes", async () => {
    const w = world()
    const holderToken = customerToken("cus_holder", "emailpass", "ai_h", now() - 60)
    const proof = await claimantProof(w)
    expect(proof.statusCode).toBe(200)
    expect(proof.body.proof_code).toMatch(/^sdr_rcv_/)
    const r = await call(recoverRoute, w.container, { proof_code: proof.body.proof_code, reason: "Customer proved the address by Google sign-in" }, { authorization: adminToken() })
    expect(r.statusCode).toBe(200)
    expect(r.body).toMatchObject({ claimant: hash12("cus_claim"), holder: hash12("cus_holder"), proof_method: "sedra_google", methods_removed: 1, sessions_revoked: true, holder_notified: "in_account_notice" })
    const [holder, claimant] = w.customers
    expect(claimant.email).toBe(EMAIL)
    expect(claimant.metadata).not.toHaveProperty("sedra_email_conflict")
    expect(holder).toMatchObject({ email: expect.stringMatching(/^recovered\.[0-9a-f]{16}@customers\.sedra\.invalid$/), first_name: "Squat", phone: "+97333000000", has_account: true })
    expect(holder.metadata).toMatchObject({ note: "kept", sedra_account_notice: { kind: "email_recovered" }, sedra_tokens_valid_after: expect.any(Number) })
    expect(w.methods.map((m) => m.id)).toEqual(["pi_c"])
    // The holder's existing token is refused by Sedra customer routes.
    const after = await call(methodsRoute, w.container, undefined, { authorization: holderToken }, { actor_type: "customer", actor_id: "cus_holder" })
    expect([after.statusCode, after.body.error.details]).toEqual([401, { reason: "session_revoked" }])
    // Audit: the proof (by the claimant) and the recovery (by the admin), with hashed ids and no email.
    expect(w.auditLogs.map((a) => [a.capability, a.actor_type])).toEqual([["customer.email_recovery.proof", "customer"], ["admin.customers.email_recovery", "user"]])
    const rec = w.auditLogs[1]
    expect(rec).toMatchObject({ actor_id: "u_admin", action_class: "sensitive", input_redacted: { reason: "Customer proved the address by Google sign-in", proof_method: "sedra_google" } })
    // The payloads carry hashed ids only and never the email (actor_id names who acted, as for every audit row).
    expect(JSON.stringify(w.auditLogs.map((a) => [a.input_redacted, a.result_summary]))).not.toMatch(/victim@|cus_holder|cus_claim/)
  })
  it("the proof code works once", async () => {
    const w = world()
    const proof = await claimantProof(w)
    await call(recoverRoute, w.container, { proof_code: proof.body.proof_code, reason: "first and only recovery" }, { authorization: adminToken() })
    const again = await call(recoverRoute, w.container, { proof_code: proof.body.proof_code, reason: "second attempt here" }, { authorization: adminToken() })
    expect([again.statusCode, again.body.error.details]).toEqual([403, { reason: "proof_required" }])
  })
})

describe("recovery is refused without fresh proof", () => {
  it("an admin cannot skip the proof: an unknown code changes nothing", async () => {
    const w = world()
    const r = await call(recoverRoute, w.container, { proof_code: "sdr_rcv_" + "x".repeat(24), reason: "trust me, it is theirs" }, { authorization: adminToken() })
    expect([r.statusCode, r.body.error.details]).toEqual([403, { reason: "proof_required" }])
    expect(w.customers[1].email).toMatch(/\.invalid$/)
  })
  it("a sign-in older than 10 minutes cannot create a proof", async () => {
    const w = world()
    const r = await claimantProof(w, now() - 11 * 60)
    expect([r.statusCode, r.body.error.details.reason]).toEqual([403, "recent_auth_required"])
  })
  it("a session signed in with a method that does not prove the address (email and password) cannot create a proof", async () => {
    const w = world()
    w.methods.push({ id: "pi_c2", provider: "emailpass", entity_id: EMAIL, user_metadata: {}, auth_identity_id: "ai_c2", customer_id: "cus_claim" })
    const r = await call(proofRoute, w.container, {}, { authorization: customerToken("cus_claim", "emailpass", "ai_c2") }, { actor_type: "customer", actor_id: "cus_claim", auth_identity_id: "ai_c2" })
    expect([r.statusCode, r.body.error.details]).toEqual([403, { reason: "proof_method_required" }])
  })
  it("nothing to recover when no unproven account holds the address", async () => {
    const w = world()
    w.methods.push({ id: "pi_h2", provider: "sedra_email", entity_id: EMAIL, user_metadata: {}, auth_identity_id: "ai_h2", customer_id: "cus_holder" })
    const r = await claimantProof(w)
    expect([r.statusCode, r.body.error.details]).toEqual([409, { reason: "nothing_to_recover" }])
  })
})

describe("recovery is refused for non-admins and credentials", () => {
  it("a signed-in person who is not a platform administrator gets 403", async () => {
    const w = world()
    const proof = await claimantProof(w)
    mockActor.platformAdmin = false
    const r = await call(recoverRoute, w.container, { proof_code: proof.body.proof_code, reason: "not an admin trying" }, { authorization: adminToken() })
    expect(r.statusCode).toBe(403)
    expect(w.customers[1].email).toMatch(/\.invalid$/)
  })
  it("API credentials (and so MCP connections) are not app sessions: 401", async () => {
    const w = world()
    const r = await call(recoverRoute, w.container, { proof_code: "sdr_rcv_" + "y".repeat(24), reason: "credential attempt" }, { authorization: "Bearer sdr_live_" + "z".repeat(40) })
    expect(r.statusCode).toBe(401)
  })
  it("a shopper token is not an app session: 401", async () => {
    const w = world()
    const r = await call(recoverRoute, w.container, { proof_code: "sdr_rcv_" + "y".repeat(24), reason: "shopper attempt" }, { authorization: customerToken("cus_claim", "sedra_google", "ai_c") })
    expect(r.statusCode).toBe(401)
  })
})
