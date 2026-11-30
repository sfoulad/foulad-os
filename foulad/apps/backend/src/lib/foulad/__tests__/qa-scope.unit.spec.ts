import { assertCredentialSeats, assertQaActorMayAct, isPermanentQaBusiness, isQaScopedBusiness, partitionInvitationsForQaIdentity, PERMANENT_QA_BUSINESSES, QA_SCOPE_REASON } from "../qa-scope"
import { issueApiClient } from "../api-clients"
import { confineToTestBusinesses } from "../app-auth"
import { provisionTenant } from "../provision"
import { isReservedBusinessHandle } from "../reserved-handles"
import { DESIGNATED_QA_BUSINESSES } from "../qa-isolation-monitor"

/**
 * QA scope (owner decision 2026-11-30): QA sessions, test identities and test credentials stay inside the permanent QA
 * businesses (qa-shop, qa-market, qa-sedra-app-1). Root cause covered: QA credentials and suite-invited members ended
 * up on noqat and arab-backup, which are real businesses.
 */
const flagged = (extra: Record<string, unknown> = {}) => ({ test_business: true, ...extra })
const T = {
  qaShop: { id: "ten_qashop", handle: "qa-shop", settings: flagged() },
  qaMarket: { id: "ten_qamarket", handle: "qa-market", settings: flagged() },
  qaApp: { id: "ten_01M8H7213HZ8F8QN21A9WFA61M", handle: "qa-sedra-app-1", settings: flagged() },
  // Real businesses, even while (wrongly) flagged as test businesses: how the suites reached them.
  noqat: { id: "ten_noqat", handle: "noqat", settings: flagged() },
  arabBackup: { id: "ten_arab", handle: "arab-backup", settings: {} },
  real: { id: "ten_real", handle: "realco", settings: {} },
  qaOnboarded: { id: "ten_onb", handle: "qa-suite-shop", settings: flagged({ onboarding: { qa_plan: true, self_service: true } }) },
  unflaggedQaHandle: { id: "ten_look", handle: "qa-lookalike", settings: {} },
}

function fake({ flaggedUsers = [] as string[] } = {}) {
  const audit: any[] = []
  const created: any[] = []
  const tenants = Object.values(T)
  const svc = {
    listTenants: async (f: any) => tenants.filter((t) => (f.id ? (Array.isArray(f.id) ? f.id : [f.id]).includes(t.id) : f.handle ? t.handle === f.handle : true)),
    listTenantMembers: async () => [],
    createApiClients: async (x: any) => { created.push(["client", x]); return { id: "apic_new", ...x } },
    createTenantMembers: async (x: any) => { created.push(["members", x]); return x },
    createTenants: async (x: any) => { created.push(["tenant", x]); return { id: "ten_x", ...x } },
  }
  const users = { listUsers: async (f: any) => (flaggedUsers.includes(f.id) ? [{ id: f.id, metadata: { sedra_qa_identity: true } }] : [{ id: f.id, metadata: {} }]) }
  const c = {
    resolve: (k: string) => {
      if (k === "foulad_tenant") return svc
      if (k === "foulad_agent_governance") return { createAuditLogs: async (r: any) => audit.push(r) }
      if (k === "user") return users
      if (k === "logger") return { warn: () => undefined, error: () => undefined, info: () => undefined }
      throw new Error(`unexpected resolve ${k}`)
    },
  }
  return { c, audit, created }
}

const qaSession = { type: "user", id: "user_qa", scopes: "*", platformAdmin: false, memberships: {}, qaSession: true } as any
const testIdentity = { type: "user", id: "user_flagged", scopes: "*", platformAdmin: false, memberships: {} } as any
const realOwner = { type: "user", id: "user_real", scopes: "*", platformAdmin: false, memberships: {} } as any
const platformAdmin = { type: "user", id: "user_flagged", scopes: "*", platformAdmin: true, memberships: {} } as any

const refused = async (p: Promise<unknown>) => {
  const e: any = await p.then(() => null, (x) => x)
  expect(e).toBeTruthy()
  expect(e.code).toBe("forbidden")
  expect(e.status ?? 403).toBe(403)
  expect(e.details?.reason).toBe(QA_SCOPE_REASON)
}

describe("QA scope: the permanent QA businesses", () => {
  it("are qa-shop, qa-market and qa-sedra-app-1 (by id), and only while flagged test_business", () => {
    expect(PERMANENT_QA_BUSINESSES.map((b) => b.handle)).toEqual(["qa-shop", "qa-market", "qa-sedra-app-1"])
    for (const t of [T.qaShop, T.qaMarket, T.qaApp]) expect(isPermanentQaBusiness(t)).toBe(true)
    expect(isPermanentQaBusiness({ ...T.qaApp, handle: "renamed" })).toBe(true) // by id
    for (const t of [T.noqat, T.arabBackup, T.real, T.qaOnboarded, T.unflaggedQaHandle]) expect(isPermanentQaBusiness(t)).toBe(false)
    expect(isPermanentQaBusiness({ ...T.qaShop, settings: {} })).toBe(false) // unflagged: not QA
    expect(isQaScopedBusiness(T.qaOnboarded)).toBe(true)
    expect(isQaScopedBusiness(T.noqat)).toBe(false) // flagged is not enough
    expect(isQaScopedBusiness({ id: "ten_a", handle: "sitra-sweets", settings: flagged({ qa_created: true }) })).toBe(true) // created as a test business
    expect(isQaScopedBusiness({ id: "ten_b", handle: "sitra-sweets", settings: { qa_created: true } })).toBe(false) // unflagged later
    // The isolation monitor watches exactly these three; noqat and arab-backup are real businesses.
    expect(DESIGNATED_QA_BUSINESSES.map((b) => b.handle)).toEqual(["qa-shop", "qa-market", "qa-sedra-app-1"])
  })
})

describe("QA scope: credential seats", () => {
  it("a QA session cannot seat a credential on noqat or arab-backup (403 qa_credential_scope, audited)", async () => {
    for (const t of [T.noqat, T.arabBackup, T.real, T.qaOnboarded]) {
      const { c, audit } = fake()
      await refused(assertCredentialSeats(c, { actor: qaSession, tenantIds: [t.id], action: "api_clients.issue" }))
      expect(audit).toEqual([expect.objectContaining({ capability: "qa.scope.refused", status: "denied", tenant_id: t.id, channel: "app.qa", result_summary: { reason: QA_SCOPE_REASON } })])
    }
  })
  it("a flagged test identity is held to the same rule; a test credential too", async () => {
    const { c } = fake({ flaggedUsers: ["user_flagged"] })
    await refused(assertCredentialSeats(c, { actor: testIdentity, tenantIds: [T.noqat.id], action: "api_clients.issue" }))
    await refused(assertCredentialSeats(c, { actor: realOwner, client: { id: "apic_qa", test_identity: true }, tenantIds: [T.real.id], action: "api_clients.approve" }))
  })
  it("QA actors may seat on the permanent QA businesses, several at once", async () => {
    const { c, audit } = fake({ flaggedUsers: ["user_flagged"] })
    await assertCredentialSeats(c, { actor: qaSession, tenantIds: [T.qaShop.id, T.qaMarket.id, T.qaApp.id], action: "api_clients.issue" })
    await assertCredentialSeats(c, { actor: testIdentity, tenantIds: [T.qaShop.id], action: "api_clients.issue" })
    expect(audit).toEqual([])
  })
  it("a credential never spans test and non-test businesses, whoever issues it", async () => {
    const { c, audit } = fake({ flaggedUsers: ["user_flagged"] })
    await refused(assertCredentialSeats(c, { actor: platformAdmin, tenantIds: [T.qaShop.id, T.noqat.id, T.real.id], action: "api_clients.console_issue" }))
    expect(audit.map((r) => r.tenant_id)).toEqual([T.real.id])
    await refused(assertCredentialSeats(c, { actor: realOwner, tenantIds: [T.qaShop.id, T.real.id], action: "api_clients.issue" }))
  })
  it("real owners and platform administrators acting on real businesses are unaffected", async () => {
    const { c, audit } = fake({ flaggedUsers: ["user_flagged"] })
    await assertCredentialSeats(c, { actor: realOwner, tenantIds: [T.real.id, T.arabBackup.id], action: "api_clients.issue" })
    await assertCredentialSeats(c, { actor: platformAdmin, tenantIds: [T.real.id], action: "api_clients.console_issue" })
    expect(audit).toEqual([])
  })
  it("owner approval of a console-issued credential: a QA owner approves only on a permanent QA business (root-cause path)", async () => {
    const { approveRequest } = require("../api-client-consent")
    const pending = (tenants: Record<string, string>, approved: Record<string, any> = {}) => ({ kind: "activation", purpose: "QA fixture", requested_by: "user_admin", requested_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString(), scopes: ["catalog:read"], tenants, approved, rev: "r1" })
    for (const [t, approvedElsewhere] of [[T.noqat, {}], [T.qaShop, { [T.real.id]: { role: "viewer", scopes: ["catalog:read"] } }]] as const) {
      const { c, audit, created } = fake()
      const svc = c.resolve("foulad_tenant") as any
      svc.listApiClients = async () => [{ id: "apic_c", status: "active", scopes: { scopes: [], pending: pending({ [t.id]: "viewer" }, approvedElsewhere) } }]
      svc.updateApiClients = async (x: any) => { created.push(["update", x]); return x }
      const owner = { ...qaSession, memberships: { [t.id]: "owner" } }
      await refused(approveRequest(c, owner, t.id, "apic_c", {}))
      expect(created).toEqual([]) // nothing seated, nothing changed
      expect(audit.length).toBeGreaterThan(0)
    }
  })
  it("issueApiClient refuses before anything is created (Core, not only the suites)", async () => {
    const { c, created, audit } = fake()
    const owner = { ...qaSession, memberships: { [T.noqat.id]: "owner", [T.qaShop.id]: "owner" } }
    await refused(issueApiClient(c, owner, { name: "x", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: T.qaShop.id, role: "viewer" }, { tenant: T.noqat.id, role: "viewer" }], expires_in_days: 1 }))
    expect(created).toEqual([])
    expect(audit).toHaveLength(1)
    const ok = await issueApiClient(c, owner, { name: "x", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: T.qaShop.id, role: "viewer" }], expires_in_days: 1 })
    expect(ok.api_client.tenants).toEqual([{ tenant_id: T.qaShop.id, role: "viewer" }])
  })
})

describe("QA scope: invitations and sessions", () => {
  it("a QA actor invites only into a QA business (permanent or QA-onboarded)", async () => {
    const { c, audit } = fake({ flaggedUsers: ["user_flagged"] })
    await refused(assertQaActorMayAct(c, qaSession, T.noqat, "invitations.create"))
    await refused(assertQaActorMayAct(c, testIdentity, T.real.id, "invitations.create"))
    await assertQaActorMayAct(c, qaSession, T.qaShop, "invitations.create")
    await assertQaActorMayAct(c, qaSession, T.qaOnboarded, "invitations.create")
    await assertQaActorMayAct(c, realOwner, T.real, "invitations.create")
    await assertQaActorMayAct(c, platformAdmin, T.real, "invitations.create")
    expect(audit).toHaveLength(2)
  })
  it("team.invitations.create (the capability) refuses a QA session on a real business before any invitation exists", async () => {
    require("../capabilities/marketplace")
    const cap = require("../registry").getCapability("team.invitations.create")
    const { c, audit } = fake()
    const invites: any[] = []
    const svc = c.resolve("foulad_tenant") as any
    svc.retrieveTenant = async (id: string) => Object.values(T).find((t) => t.id === id)
    const container = { resolve: (k: string) => (k === "foulad_app_access" ? { createInvitations: async (x: any) => { invites.push(x); return { id: "inv", ...x } } } : c.resolve(k)) }
    const ctx = (tenantId: string) => ({ container, tenantId, vendorId: null, actor: { ...qaSession, memberships: { [tenantId]: "owner" } } }) as any
    const e: any = await cap.handler(ctx(T.noqat.id), { role: "viewer", email: "x@example.com" }).then(() => null, (x: any) => x)
    expect(e?.details?.reason).toBe(QA_SCOPE_REASON)
    expect(invites).toEqual([])
    expect(audit).toEqual([expect.objectContaining({ capability: "qa.scope.refused", tenant_id: T.noqat.id, status: "denied" })])
  })
  it("the email-bound invitation path at sign-in never seats a QA identity on a non-QA business", async () => {
    const { c, audit } = fake()
    const invites = [{ id: "inv_1", tenant_id: T.qaShop.id }, { id: "inv_2", tenant_id: T.noqat.id }, { id: "inv_3", tenant_id: T.real.id }]
    const qa = await partitionInvitationsForQaIdentity(c, "user_qa", true, invites)
    expect(qa.accept.map((i) => i.id)).toEqual(["inv_1"])
    expect(qa.refused.map((i) => i.id)).toEqual(["inv_2", "inv_3"])
    expect(audit.map((r) => [r.capability, r.status, r.tenant_id])).toEqual([["qa.scope.refused", "denied", T.noqat.id], ["qa.scope.refused", "denied", T.real.id]])
    const person = await partitionInvitationsForQaIdentity(c, "user_real", false, invites)
    expect(person.accept).toHaveLength(3)
  })
  it("a QA session keeps only QA-business memberships: a flagged real business is dropped", async () => {
    const { c } = fake()
    const memberships = Object.fromEntries(Object.values(T).map((t) => [t.id, "owner"]))
    const confined = await confineToTestBusinesses(c, { type: "user", id: "user_qa", platformAdmin: true, memberships, vendorScopes: {} })
    expect(Object.keys(confined.memberships).sort()).toEqual([T.qaApp.id, T.qaMarket.id, T.qaOnboarded.id, T.qaShop.id].sort())
    expect(confined.platformAdmin).toBe(false)
  })
})

describe("reserved business handle qa-isolation-probe", () => {
  it("can never be created by provisioning (console and onboarding both go through provisionTenant)", async () => {
    expect(isReservedBusinessHandle("qa-isolation-probe")).toBe(true)
    expect(isReservedBusinessHandle(" QA-Isolation-Probe ")).toBe(true)
    expect(isReservedBusinessHandle("qa-shop")).toBe(false)
    const { c, created } = fake()
    const e: any = await provisionTenant(c as any, { handle: "qa-isolation-probe", name: "Probe" } as any).then(() => null, (x) => x)
    expect(e?.code).toBe("invalid_input")
    expect(e?.details?.reason).toBe("handle_reserved")
    expect(created).toEqual([])
  })
  it("the admin tenant create path and onboarding use the reservation", () => {
    const fs = require("fs")
    const path = require("path")
    const route = fs.readFileSync(path.join(__dirname, "../../../api/foulad/app/admin/tenants/route.ts"), "utf8")
    expect(route).toMatch(/provisionTenant\(req\.scope, \{ handle: b\.handle/)
    const onb = fs.readFileSync(path.join(__dirname, "../onboarding/provisioning.ts"), "utf8")
    expect(onb).toMatch(/isReservedBusinessHandle\(handle\) \|\| \(await tenants\.listTenants\(\{ handle \}/)
  })
})
