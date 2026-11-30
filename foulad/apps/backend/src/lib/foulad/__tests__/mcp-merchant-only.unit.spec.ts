jest.mock("../scope", () => ({ TenantScope: { salesChannelIds: async () => [], stockLocationIds: async () => [] }, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
jest.mock("../onboarding/policy", () => ({ getPolicy: async () => ({ phone_requirement: "off" }) }))
import fs from "fs"
import path from "path"
import { listCapabilities } from "../capabilities"
import { invoke, decideApproval } from "../pipeline"
import { actorFromApiKey } from "../actor"
import { generateSecret } from "../keys"
import { issueApiClient } from "../api-clients"
import { authorizationOptions, authorizeAssistant } from "../ai-authorization"
import { looksLikeApiCredential, merchantOnlyActor, mustBeMerchantOnly, usableBy } from "../merchant-only"
import { appRoute } from "../../../api/foulad/app/_route"
import { GET as catalogRoute } from "../../../api/foulad/agent/capabilities/route"
import { TENANT_MODULE } from "../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import type { Actor } from "../authz"

/**
 * ADR 0015 (foulad/docs/adr/0015-mcp-merchant-only.md): Sedra MCP is a merchant-facing capability only.
 * MANDATORY security regression tests: any future MCP change must keep every test in this file passing.
 * Runs the real pipeline, catalog route and app-route wrapper with an in-memory container.
 */
type Row = Record<string, any>
function container() {
  const tenants: Row[] = [
    { id: "ten_a", handle: "shop-a", name: "Shop A", status: "active", settings: {} },
    { id: "ten_b", handle: "shop-b", name: "Shop B", status: "active", settings: {} },
    { id: "ten_c", handle: "shop-c", name: "Shop C", status: "active", settings: {} },
  ]
  const members: Row[] = []
  const clients: Row[] = []
  const audits: Row[] = []
  const approvals: Row[] = []
  const idem: Row[] = []
  const admins = new Set<string>()
  const match = (r: Row, f: Row) => Object.entries(f).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v))
  let n = 0
  const tm = {
    listTenants: async (f: Row) => tenants.filter((t) => match(t, f)),
    retrieveTenant: async (id: string) => tenants.find((t) => t.id === id),
    listTenantMembers: async (f: Row) => members.filter((m) => match(m, f)),
    createTenantMembers: async (d: Row | Row[]) => { for (const x of [d].flat()) members.push({ id: `mem_${++n}`, ...x }) },
    listApiClients: async (f: Row) => clients.filter((c) => match(c, f)),
    createApiClients: async (d: Row) => { const r = { id: `apic_${++n}`, status: "active", ...d }; clients.push(r); return r },
    updateApiClients: async (d: Row) => { Object.assign(clients.find((c) => c.id === d.id) ?? {}, d) },
    listPlatformAdmins: async (f: Row) => (admins.has(f.user_id) ? [{ user_id: f.user_id }] : []),
  }
  const gov = {
    createAuditLogs: async (d: Row) => { const r = { id: `aud_${audits.length + 1}`, ...d }; audits.push(r); return r },
    listIdempotencyRecords: async (f: Row) => idem.filter((x) => x.actor_id === f.actor_id && x.key === f.key),
    createIdempotencyRecords: async (d: Row) => { idem.push(d); return d },
    createApprovalRequests: async (d: Row) => { const r = { id: `apr_${approvals.length + 1}`, status: "pending", ...d }; approvals.push(r); return r },
    listApprovalRequests: async (f: Row) => approvals.filter((a) => match(a, f)),
    updateApprovalRequests: async (d: Row) => { Object.assign(approvals.find((a) => a.id === d.id) ?? {}, d) },
    listJobRuns: async () => [{ name: "secret-platform-job" }],
  }
  const c = {
    resolve: (k: string) => {
      if (k === TENANT_MODULE) return tm
      if (k === AGENT_GOVERNANCE_MODULE) return gov
      if (k === "logger") return { warn() {}, error() {}, info() {} }
      return undefined
    },
  }
  return { c, tm, gov, members, clients, audits, approvals, admins }
}

/** A person who is BOTH a platform administrator and a merchant (owner of shop-a only). */
const adminMerchant: Actor = { type: "user", id: "user_admin", scopes: "*", platformAdmin: true, memberships: { ten_a: "owner" } }
/** An MCP connection that (through a bug or a stale record) claims platform powers: must still act as a merchant. */
const conn = (role: string, scopes: string[], extra: Partial<Actor> = {}): Actor => ({ type: "api_client", id: "apic_conn", scopes: scopes as any, platformAdmin: true, memberships: { ten_a: role } as any, ...extra })
const ALL = ["platform:read", "catalog:read", "catalog:write", "inventory:read", "orders:read", "orders:write", "customers:read", "reports:read", "storefront:read", "storefront:write", "operations:read", "bookings:read", "promotions:read"]
const READ = ALL.filter((s) => s.endsWith(":read"))
let k = 0
const call = (c: any, actor: Actor, capability: string, tenant: string | null, input: any = {}, channel: any = "mcp", write = false) =>
  invoke(c, actor, { capability, tenant, input, ...(write ? { idempotency_key: `mo-test-${++k}` } : {}) }, { channel }) as Promise<any>

function res() {
  const r: any = { statusCode: 200, body: undefined, headers: {} as Row }
  r.status = (s: number) => ((r.statusCode = s), r)
  r.json = (b: any) => ((r.body = b), r)
  r.setHeader = (h: string, v: string) => ((r.headers[h] = v), r)
  return r
}

describe("ADR 0015: one Core guard for credentials and the MCP channel", () => {
  it("any machine credential, and any MCP-channel request, is evaluated merchant-only", () => {
    expect(mustBeMerchantOnly({ type: "api_client" }, "rest")).toBe(true)
    expect(mustBeMerchantOnly({ type: "device" }, "device")).toBe(true)
    expect(mustBeMerchantOnly({ type: "user" }, "mcp")).toBe(true)
    expect(mustBeMerchantOnly({ type: "user" }, "mcp.qa")).toBe(true)
    expect(mustBeMerchantOnly({ type: "user" }, "app")).toBe(false)
    const a = merchantOnlyActor({ ...adminMerchant, qaReviewer: true } as any)
    expect(a.platformAdmin).toBe(false)
    expect((a as any).qaReviewer).toBeUndefined()
    expect(a.memberships).toEqual({ ten_a: "owner" })
  })

  it("a connection authorized by a platform administrator authenticates with platformAdmin false and only its own businesses", async () => {
    const { c, clients, members, admins } = container()
    admins.add("user_admin")
    const s = generateSecret("ai")
    clients.push({ id: "apic_x", name: "Claude", key_prefix: s.prefix, key_hash: s.hash, status: "active", scopes: { scopes: ALL }, created_by: "user_admin", last_used_at: new Date() })
    members.push({ id: "m1", tenant_id: "ten_a", actor_type: "api_client", actor_id: "apic_x", role: "manager" })
    const actor = await actorFromApiKey(c, `Bearer ${s.token}`)
    expect(actor).toMatchObject({ type: "api_client", platformAdmin: false, memberships: { ten_a: "manager" } })
  })

  it("an admin+merchant person's request on the MCP channel has no platform powers", async () => {
    const { c } = container()
    expect((await call(c, adminMerchant, "jobs.status", null)).error.code).toBe("forbidden")
    expect((await call(c, adminMerchant, "tenant.config.get", "shop-b")).error.code).toBe("tenant_forbidden")
    const tl = await call(c, adminMerchant, "tenants.list", null)
    expect(tl.data.map((t: any) => t.handle)).toEqual(["shop-a"])
    // The same person in the Sedra app (not MCP) keeps platform administration.
    expect((await call(c, adminMerchant, "jobs.status", null, {}, "app")).ok).toBe(true)
  })
})

describe("ADR 0015: platform-only capabilities and platform-wide data are never reachable", () => {
  it("platform-only capabilities are refused with 403 even for a connection that claims platformAdmin", async () => {
    const { c } = container()
    for (const ch of ["mcp", "rest"]) {
      const r = await call(c, conn("owner", ALL), "jobs.status", null, {}, ch)
      expect(r.ok).toBe(false)
      expect(r.error.code).toBe("forbidden")
    }
  })

  it("tenants.list, platform.whoami and reports.compare_businesses cover only the connection's businesses", async () => {
    const { c } = container()
    const a = conn("viewer", READ)
    expect((await call(c, a, "tenants.list", null)).data.map((t: any) => t.id)).toEqual(["ten_a"])
    expect((await call(c, a, "platform.whoami", null)).data).toMatchObject({ platform_admin: false, memberships: { ten_a: "viewer" } })
    const cmp = await call(c, a, "reports.compare_businesses", null, {})
    // Either it reports only shop-a, or it fails for lack of sales data in this fake; it never lists shop-b/shop-c.
    expect(JSON.stringify(cmp)).not.toMatch(/shop-b|shop-c/)
  })

  it("the capability catalog never describes a platform-only capability to a credential", async () => {
    const { c, clients, members } = container()
    const s = generateSecret("ai")
    clients.push({ id: "apic_y", name: "Claude", key_prefix: s.prefix, key_hash: s.hash, status: "active", scopes: { scopes: ALL }, last_used_at: new Date() })
    members.push({ id: "m2", tenant_id: "ten_a", actor_type: "api_client", actor_id: "apic_y", role: "owner" })
    const r = res()
    await catalogRoute({ scope: c, headers: { authorization: `Bearer ${s.token}` } } as any, r)
    expect(r.statusCode).toBe(200)
    const names = r.body.capabilities.map((x: any) => x.name)
    const platformOnly = listCapabilities().filter((x) => x.platformOnly).map((x) => x.name)
    expect(platformOnly.length).toBeGreaterThan(0)
    for (const p of platformOnly) expect(names).not.toContain(p)
    expect(r.body.capabilities.filter((x: any) => x.platform_only)).toEqual([])
    expect(r.body.capabilities.filter((x: any) => x.human_only && x.usable)).toEqual([])
    // platform.capabilities (the same list through the pipeline) agrees.
    const viaCap = await call(c, conn("owner", ALL), "platform.capabilities", null)
    for (const p of platformOnly) expect(viaCap.data.map((x: any) => x.name)).not.toContain(p)
  })

  it("no capability offered to credentials lists businesses, customers or revenue outside the caller's memberships", () => {
    // Every non-business capability a credential may use is on this reviewed list. A new one must be reviewed for
    // platform-wide data (ADR 0015) before it is added here.
    const reviewed = ["platform.capabilities", "platform.whoami", "tenants.list", "reports.compare_businesses", "participation.marketplaces.list", "website.schema"]
    const offered = listCapabilities().filter((x) => !x.tenantScoped && !x.platformOnly && !x.humanOnly).map((x) => x.name).sort()
    expect(offered).toEqual([...reviewed].sort())
  })
})

describe("ADR 0015: roles, business isolation and switching", () => {
  it("a viewer (read-only) connection cannot write, and write tools are not usable for it", async () => {
    const { c } = container()
    const v = conn("viewer", ALL)
    for (const cap of ["website.preview_link", "domains.check", "customers.notes.update"]) {
      const def = listCapabilities().find((x) => x.name === cap)!
      expect(usableBy(merchantOnlyActor(v), def)).toBe(false)
    }
    const r = await call(c, v, "website.preview_link", "shop-a", {}, "mcp", true)
    expect(r.error.code).toBe("tenant_forbidden")
  })

  it("each role reaches exactly its minimum role, never more", async () => {
    const { c } = container()
    const roles = ["viewer", "operator", "manager", "owner"] as const
    const rank = { viewer: 1, operator: 2, manager: 3, owner: 4 }
    // One business capability per minimum role, checked at Core (role is evaluated before the handler runs).
    const sample = { viewer: "tenant.config.get", operator: "customers.notes.update", manager: "website.preview_link", owner: "domains.add" }
    for (const role of roles) {
      for (const [min, cap] of Object.entries(sample)) {
        const def = listCapabilities().find((x) => x.name === cap)!
        expect(def.minRole).toBe(min)
        const usable = usableBy(merchantOnlyActor(conn(role, ALL)), def)
        expect(usable).toBe(rank[role] >= rank[min as keyof typeof rank])
        if (rank[role] < rank[min as keyof typeof rank]) {
          const r = await call(c, conn(role, ALL), cap, "shop-a", {}, "mcp", def.action !== "read")
          expect(r.error.code).toBe("tenant_forbidden")
        }
      }
    }
  })

  it("people-only capabilities (team, credentials, payouts) are refused to every connection role", async () => {
    const { c } = container()
    for (const cap of listCapabilities().filter((x) => x.humanOnly && x.tenantScoped).slice(0, 10)) {
      const r = await call(c, conn("owner", ALL), cap.name, "shop-a", {}, "mcp", cap.action !== "read")
      expect(r.error.code).toBe("forbidden")
    }
  })

  it("select_business (tenant.config.get) cannot reach a business outside the connection's grant; unknown looks the same", async () => {
    const { c } = container()
    const a = conn("owner", ALL)
    expect((await call(c, a, "tenant.config.get", "shop-a")).ok).toBe(true)
    const other = await call(c, a, "tenant.config.get", "shop-b")
    const unknown = await call(c, a, "tenant.config.get", "no-such-shop")
    expect(other.error.code).toBe("tenant_forbidden")
    expect(unknown.error.code).toBe("tenant_forbidden")
    expect(other.tenant_id).toBeNull()
  })
})

describe("ADR 0015: approvals stay at Core", () => {
  it("a sensitive change by a connection only creates a pending approval; nothing runs", async () => {
    const { c, approvals } = container()
    const r = await call(c, conn("manager", ALL), "website.rollback", "shop-a", { version: 1 }, "mcp", true)
    expect(r.status).toBe("pending_approval")
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({ requested_by_type: "api_client", status: "pending" })
  })

  it("a connection can never decide an approval, even one claiming platform powers", async () => {
    const { c, approvals } = container()
    approvals.push({ id: "apr_x", tenant_id: "ten_a", capability: "website.rollback", status: "pending", expires_at: new Date(Date.now() + 3600e3) })
    await expect(decideApproval(c, merchantOnlyActor(conn("owner", ALL)), "apr_x", "approve")).rejects.toMatchObject({ code: "forbidden" })
    expect(approvals[0].status).toBe("pending")
  })

  it("no capability lets a credential decide approvals (decided only through the Sedra app or admin routes)", () => {
    // bookings.approve accepts a customer's booking request (a business operation), not a Sedra approval request.
    const dir = path.join(__dirname, "../capabilities")
    for (const f of fs.readdirSync(dir)) expect([f, /decideApproval|updateApprovalRequests/.test(fs.readFileSync(path.join(dir, f), "utf8"))]).toEqual([f, false])
  })
})

describe("ADR 0015: no MCP credential for a business the person does not own by membership", () => {
  it("a platform administrator cannot authorize an assistant for a business they are not a member of (hand-edited consent POST)", async () => {
    const { c, clients } = container()
    for (const tenant of ["shop-b", "ten_b", "shop-c"]) {
      const e: any = await authorizeAssistant(c, adminMerchant, { tenant, access: "assistant", expires_in_days: 1, client: { name: "Claude" } } as any).catch((x) => x)
      expect(["not_a_member", "tenant_forbidden"]).toContain(e?.code)
      expect(e?.status).toBe(403)
    }
    expect(clients).toHaveLength(0)
  })

  it("a platform administrator who really owns a business connects it, with the access level's role and no platform powers", async () => {
    const { c, clients, members, admins } = container()
    admins.add("user_admin")
    const r = await authorizeAssistant(c, adminMerchant, { tenant: "shop-a", access: "assistant", expires_in_days: 1, client: { name: "Claude" } } as any)
    expect(r.connection).toMatchObject({ tenant: { id: "ten_a" }, role: "manager", access: "assistant" })
    expect(clients).toHaveLength(1)
    expect(members.filter((m) => m.actor_type === "api_client")).toEqual([expect.objectContaining({ tenant_id: "ten_a", role: "manager" })])
    expect(clients[0].scopes.connected.authorized_by).toBe("user_admin")
    // The credential it produced is merchant-only: shop-a with the manager role, nothing else.
    const actor = await actorFromApiKey(c, `Bearer ${r.token}`)
    expect(actor).toMatchObject({ platformAdmin: false, memberships: { ten_a: "manager" } })
    // Read-only access gets exactly the viewer role.
    const ro = await authorizeAssistant(c, adminMerchant, { tenant: "shop-a", access: "read_only", expires_in_days: 1, client: { name: "Claude" } } as any)
    expect(ro.connection.role).toBe("viewer")
  })

  it("an owner who is not an administrator is unaffected; a non-owner member is refused", async () => {
    const { c } = container()
    const owner: Actor = { type: "user", id: "user_o", scopes: "*", platformAdmin: false, memberships: { ten_b: "owner" } }
    await expect(authorizeAssistant(c, owner, { tenant: "shop-b", access: "read_only", expires_in_days: 1, client: { name: "Claude" } } as any)).resolves.toHaveProperty("token")
    const mgr: Actor = { type: "user", id: "user_m", scopes: "*", platformAdmin: true, memberships: { ten_b: "manager" } }
    await expect(authorizeAssistant(c, mgr, { tenant: "shop-b", access: "read_only", expires_in_days: 1, client: { name: "Claude" } } as any)).rejects.toMatchObject({ code: "tenant_forbidden" })
  })

  it("a platform administrator cannot issue a merchant credential (sdr_ai_/sdr_int_) outside their memberships", async () => {
    const { c, clients } = container()
    await expect(issueApiClient(c, adminMerchant, { name: "x", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: "shop-b", role: "viewer" }], expires_in_days: 1 })).rejects.toMatchObject({ code: "tenant_forbidden" })
    expect(clients).toHaveLength(0)
    // Their own business works, as for any owner.
    await expect(issueApiClient(c, adminMerchant, { name: "x", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: "shop-a", role: "viewer" }], expires_in_days: 1 })).resolves.toHaveProperty("token")
  })

  it("the consent page offers an admin+merchant person exactly their own businesses", async () => {
    const { c } = container()
    const o = await authorizationOptions(c, adminMerchant, { name: "Claude" })
    expect(o.businesses.map((b: any) => b.handle)).toEqual(["shop-a"])
  })

  it("connections get no platform scope: every scope offered to assistants is a merchant scope", () => {
    const { SCOPE_INFO } = require("../ai-authorization")
    // platform:read is the merchant's own "which businesses and features can I use"; there is no platform-admin scope.
    expect(SCOPE_INFO["platform:read"].en).toMatch(/businesses and features you can use/)
    expect(Object.keys(SCOPE_INFO).filter((s) => /admin|super/.test(s))).toEqual([])
  })
})

describe("ADR 0015: the Sedra app API and /sedra/app/admin/* refuse API and connection credentials", () => {
  it("recognizes every credential form", () => {
    for (const t of ["sdr_ai_0123456789ab_x", "Bearer sdr_int_0123456789ab_x", "bearer fos_ai_0123456789ab_x"]) expect(looksLikeApiCredential(t)).toBe(true)
    for (const t of [undefined, "", "Bearer eyJhbGciOi", "sdr_dev_0123456789ab_x"]) expect(looksLikeApiCredential(t)).toBe(false)
  })

  it("appRoute answers 403 before any session lookup or handler", async () => {
    const fn = jest.fn()
    const handler = appRoute({ superAdmin: true }, fn)
    const r = res()
    const s = generateSecret("ai")
    await handler({ scope: { resolve: () => { throw new Error("must not resolve") } }, headers: { authorization: `Bearer ${s.token}` }, path: "/sedra/app/admin/overview", body: {}, query: {}, socket: {} } as any, r)
    expect(r.statusCode).toBe(403)
    expect(r.body.error.details.reason).toBe("api_credential_not_allowed")
    expect(fn).not.toHaveBeenCalled()
  })

  it("every /sedra/app/admin/* route requires a platform administrator session (static check)", () => {
    const root = path.join(__dirname, "../../../api/foulad/app/admin")
    const files: string[] = []
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : e.name === "route.ts" && files.push(path.join(d, e.name)) }
    walk(root)
    expect(files.length).toBeGreaterThan(20)
    // Static metadata (filter and metric definitions, no data) is the only admin route open to any signed-in person.
    const staticOnly = new Set(["finance/filters/route.ts"])
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8")
      const rel = path.relative(root, f)
      expect(src).toMatch(/appRoute\(/)
      if (staticOnly.has(rel)) continue
      const calls = src.match(/appRoute\(\{[^}]*\}/g) ?? []
      for (const call of calls) expect([rel, call.includes("superAdmin: true")]).toEqual([rel, true])
    }
    // Every Sedra path alias points to its implementation.
    const aliasRoot = path.join(__dirname, "../../../api/sedra/app/admin")
    const aliases: string[] = []
    const walk2 = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk2(path.join(d, e.name)) : e.name === "route.ts" && aliases.push(path.join(d, e.name)) }
    walk2(aliasRoot)
    for (const a of aliases) expect(fs.readFileSync(a, "utf8")).toMatch(/export \* from "(\.\.\/)+foulad\/app\/admin\//)
  })
})
