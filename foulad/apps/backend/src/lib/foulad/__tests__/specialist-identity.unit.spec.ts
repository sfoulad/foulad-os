jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { getCapability } from "../capabilities"
import { invoke } from "../pipeline"
import { identitiesFor, specialistId, specialistIdentity, SPECIALIST_DEFAULTS } from "../specialist-identity"
import { BUSINESS_MEMORY_MODULE } from "../../../modules/business-memory"
import { TENANT_MODULE } from "../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"

/**
 * Specialist identity and name personalisation (Build 13, D14). Runs through the real capability pipeline with an
 * in-memory container: tenancy, roles, people-only writes, idempotency and audit are the production code paths.
 */
type Row = Record<string, any>
function container() {
  const settings: Row[] = []
  const audits: Row[] = []
  const idem: Row[] = []
  const tenants = [{ id: "ten_a", handle: "shop-a", status: "active" }, { id: "ten_b", handle: "shop-b", status: "active" }]
  let n = 0
  const bm = {
    listWorkspaceSettings: async (f: Row) => settings.filter((s) => s.tenant_id === f.tenant_id && !s.deleted_at),
    createWorkspaceSettings: async (d: Row) => {
      if (settings.some((s) => s.tenant_id === d.tenant_id)) throw Object.assign(new Error("duplicate key"), { code: "23505" })
      const r = { id: `bws_${++n}`, deleted_at: null, ...d }
      settings.push(r)
      return r
    },
  }
  const pg = {
    raw: async (sql: string, p: any[]) => {
      if (!sql.startsWith(`update "foulad_business_workspace_settings"`)) throw new Error(`unexpected SQL: ${sql}`)
      const [office, by, id, tenant, rev] = p
      const r = settings.find((s) => s.id === id && s.tenant_id === tenant && !s.deleted_at && (s.office?.revision ?? 0) === rev)
      if (!r) return { rows: [] }
      Object.assign(r, { office: JSON.parse(office), updated_by: by })
      return { rows: [{ id }] }
    },
  }
  const gov = {
    createAuditLogs: async (d: Row) => { const r = { id: `aud_${audits.length + 1}`, ...d }; audits.push(r); return r },
    listIdempotencyRecords: async (f: Row) => idem.filter((x) => x.actor_id === f.actor_id && x.key === f.key),
    createIdempotencyRecords: async (d: Row) => { idem.push(d); return d },
  }
  const tm = {
    listTenants: async (f: Row) => tenants.filter((t) => (f.id ? t.id === f.id : t.handle === f.handle)),
    retrieveTenant: async (id: string) => tenants.find((t) => t.id === id),
  }
  const ai = { calls: 0 }
  const c = {
    resolve: (k: string) => {
      if (k === BUSINESS_MEMORY_MODULE) return bm
      if (k === TENANT_MODULE) return tm
      if (k === AGENT_GOVERNANCE_MODULE) return gov
      if (k === "__pg_connection__") return pg
      if (k === "logger") return { warn() {}, error() {}, info() {} }
      // Anything AI-related would be resolved here; it never is.
      ai.calls++
      return undefined
    },
  }
  return { c, settings, audits, ai }
}
const user = (id: string, roles: Record<string, string>) => ({ type: "user" as const, id, scopes: "*" as const, platformAdmin: false, memberships: roles as any, context: "merchant" as const })
const owner = user("user_owner", { ten_a: "owner" })
const manager = user("user_mgr", { ten_a: "manager" })
const viewer = user("user_view", { ten_a: "viewer" })
const assistant = { type: "api_client" as const, id: "apic_1", scopes: ["platform:read"] as any, platformAdmin: false, memberships: { ten_a: "owner" } as any }
let k = 0
const get = (c: any, actor: any, input: any = {}, tenant = "ten_a") => invoke(c, actor, { capability: "office.personalisation.get", tenant, input }, { channel: "app" }) as Promise<any>
const set = (c: any, actor: any, input: any, tenant = "ten_a") => invoke(c, actor, { capability: "office.personalisation.set", tenant, input, idempotency_key: `test-key-${++k}` }, { channel: "app" }) as Promise<any>

describe("specialist identity: defaults", () => {
  it("returns the six specialists with personal names, role labels, stable ids and default looks", async () => {
    const { c } = container()
    const r = await get(c, viewer)
    expect(r.ok).toBe(true)
    const byKey = Object.fromEntries(r.data.identities.map((x: any) => [x.key, x]))
    expect(Object.keys(byKey)).toEqual(["manager", "sales", "finance", "inventory", "marketing", "support"])
    expect(byKey.manager).toMatchObject({ default_name: { en: "Khalid", ar: "خالد" }, role: { en: "Business Manager", ar: "المدير" }, display_name: null, name: { resolved: "Khalid", en: "Khalid", ar: "خالد" }, customised: false, palette: null, default_appearance: "look:v1:2,0,ghutra,7,none" })
    expect(byKey.sales).toMatchObject({ default_name: { en: "Sara", ar: "سارة" }, role: { en: "Sales & Orders", ar: "المبيعات" }, default_appearance: "look:v1:0,1,hijab,2,none" })
    expect(byKey.finance).toMatchObject({ default_name: { en: "Zain", ar: "زين" }, role: { en: "Finance & Payments", ar: "المالية" } })
    expect(byKey.inventory).toMatchObject({ default_name: { en: "Ali", ar: "علي" }, role: { en: "Inventory & Operations", ar: "المخزون" } })
    expect(byKey.marketing).toMatchObject({ default_name: { en: "Maryam", ar: "مريم" }, role: { en: "Marketing", ar: "التسويق" } })
    expect(byKey.support).toMatchObject({ default_name: { en: "Noor", ar: "نور" }, role: { en: "Customer Support", ar: "الدعم" } })
    expect(r.data).toMatchObject({ revision: 0, specialists: {}, seasonal_decorations: false, keys: ["manager", "sales", "finance", "inventory", "marketing", "support"] })
  })

  it("specialist_id is stable per business and key, and differs between businesses", () => {
    expect(specialistId("ten_a", "finance")).toBe(specialistId("ten_a", "finance"))
    expect(specialistId("ten_a", "finance")).toMatch(/^spc_[a-z2-7]{26}$/)
    expect(specialistId("ten_a", "finance")).not.toBe(specialistId("ten_b", "finance"))
    expect(specialistId("ten_a", "finance")).not.toBe(specialistId("ten_a", "sales"))
  })

  it("resolves the name in the request language", async () => {
    const { c } = container()
    const ar = await get(c, viewer, { lang: "ar" })
    expect(ar.data.identities[2].name).toEqual({ resolved: "زين", en: "Zain", ar: "زين" })
  })
})

describe("specialist identity: renaming", () => {
  it("renames, keeps keys and roles, increments revision and resolves the merchant name in both languages", async () => {
    const { c } = container()
    const r = await set(c, manager, { if_revision: 0, specialists: { finance: { display_name: "  Omar  " } } })
    expect(r.ok).toBe(true)
    const fin = r.data.identities.find((x: any) => x.key === "finance")
    expect(fin).toMatchObject({ key: "finance", role: { en: "Finance & Payments" }, display_name: "Omar", name: { resolved: "Omar", en: "Omar", ar: "Omar" }, customised: true })
    expect(fin.specialist_id).toBe(specialistId("ten_a", "finance"))
    expect(r.data.revision).toBe(1)
    expect((await get(c, viewer)).data.revision).toBe(1)
  })

  it("validates display names: trimmed 1-24, any script, no control or formatting characters", async () => {
    const { c } = container()
    for (const bad of ["", "   ", "x".repeat(25), "Om\u0000ar", "Om‎ar", "A\u2028B"]) {
      const r = await set(c, manager, { specialists: { finance: { display_name: bad } } })
      expect([bad, r.ok, r.error?.code]).toEqual([bad, false, "invalid_input"])
    }
    for (const good of ["زين", "Zain Al-Abdulla", "Ali 2", "Nour é"]) expect((await set(c, manager, { specialists: { inventory: { display_name: good } } })).ok).toBe(true)
    expect((await set(c, manager, { specialists: { orders: { display_name: "X" } } })).error.code).toBe("invalid_input") // unknown key
  })

  it("restores one name with display_name: null and everything for a specialist with null", async () => {
    const { c } = container()
    await set(c, manager, { specialists: { finance: { display_name: "Omar", palette: { shirt: 3 } }, sales: { display_name: "Huda" } } })
    let r = await set(c, manager, { specialists: { finance: { display_name: null } } })
    let fin = r.data.identities.find((x: any) => x.key === "finance")
    expect(fin).toMatchObject({ display_name: null, name: { en: "Zain" }, palette: { shirt: 3 }, customised: true })
    r = await set(c, manager, { specialists: { finance: null } })
    fin = r.data.identities.find((x: any) => x.key === "finance")
    expect(fin).toMatchObject({ display_name: null, palette: null, customised: false })
    expect(r.data.identities.find((x: any) => x.key === "sales").display_name).toBe("Huda")
  })

  it("refuses a stale if_revision with 409 and changes nothing", async () => {
    const { c, settings } = container()
    await set(c, manager, { if_revision: 0, specialists: { finance: { display_name: "Omar" } } })
    const r = await set(c, owner, { if_revision: 0, specialists: { finance: { display_name: "Yusuf" } } })
    expect(r).toMatchObject({ ok: false, error: { code: "conflict", details: { reason: "revision_mismatch", current_revision: 1 } } })
    expect(settings[0].office.specialists.finance.display_name).toBe("Omar")
  })

  it("the stored compare-and-set refuses a concurrent writer even without if_revision", async () => {
    const { c, settings } = container()
    await set(c, manager, { specialists: { finance: { display_name: "Omar" } } })
    // Another writer commits between this request's read and its write.
    const bm = c.resolve(BUSINESS_MEMORY_MODULE) as any
    const realList = bm.listWorkspaceSettings
    bm.listWorkspaceSettings = async (f: any) => { const rows = await realList(f); const snap = rows.map((r: any) => ({ ...r, office: JSON.parse(JSON.stringify(r.office)) })); settings[0].office.revision = 2; return snap }
    const r = await set(c, owner, { specialists: { finance: { display_name: "Yusuf" } } })
    expect(r).toMatchObject({ ok: false, error: { code: "conflict" } })
  })

  it("renaming never touches keys or roles (defaults are code, the stored row holds only overrides)", async () => {
    const { c, settings } = container()
    await set(c, manager, { specialists: { manager: { display_name: "Abu Ahmed" } } })
    expect(settings[0].office.specialists).toEqual({ manager: { display_name: "Abu Ahmed" } })
    expect(SPECIALIST_DEFAULTS.find((d) => d.key === "manager")!.role.ar).toBe("المدير")
  })
})

describe("specialist identity: permissions, tenancy, audit, no AI", () => {
  it("viewers read but cannot write; assistants cannot write; managers and owners can", async () => {
    const { c } = container()
    expect((await get(c, viewer)).ok).toBe(true)
    expect((await set(c, viewer, { specialists: { finance: { display_name: "X" } } })).error.code).toBe("tenant_forbidden")
    expect((await set(c, assistant, { specialists: { finance: { display_name: "X" } } })).error.code).toBe("forbidden")
    expect((await set(c, manager, { specialists: { finance: { display_name: "X" } } })).ok).toBe(true)
    expect((await set(c, owner, { specialists: { finance: { display_name: "Y" } } })).ok).toBe(true)
    expect(getCapability("office.personalisation.set")).toMatchObject({ minRole: "manager", humanOnly: true, tenantScoped: true })
  })

  it("isolates businesses: one business's names never appear in another, and non-members are refused", async () => {
    const { c } = container()
    await set(c, manager, { specialists: { finance: { display_name: "Omar" } } })
    const both = user("user_both", { ten_a: "viewer", ten_b: "owner" })
    const b = await get(c, both, {}, "ten_b")
    expect(b.data.identities.find((x: any) => x.key === "finance").display_name).toBeNull()
    expect((await get(c, manager, {}, "ten_b")).ok).toBe(false)
    expect(await identitiesFor(c, "ten_b")).toEqual(expect.arrayContaining([expect.objectContaining({ key: "finance", display_name: null })]))
    expect((await specialistIdentity(c, "ten_a", "finance"))!.name.resolved).toBe("Omar")
    expect(await specialistIdentity(c, "ten_a", "orders")).toBeNull()
  })

  it("audits every change with old -> new names, who and the channel, without secrets", async () => {
    const { c, audits } = container()
    await set(c, manager, { specialists: { finance: { display_name: "Omar" } } })
    await set(c, owner, { specialists: { finance: { display_name: "Yusuf" }, sales: { palette: { shirt: 1 } } } })
    const changes = audits.filter((a) => a.capability === "office.personalisation.changed")
    expect(changes).toHaveLength(2)
    expect(changes[1]).toMatchObject({ actor_id: "user_owner", tenant_id: "ten_a", input_redacted: { channel: "app" }, result_summary: { revision: 2, changes: [{ key: "finance", display_name: { old: "Omar", new: "Yusuf" }, palette_changed: false }, { key: "sales", display_name: { old: null, new: null }, palette_changed: true }] } })
    expect(JSON.stringify(changes)).not.toMatch(/secret|token|password/i)
  })

  it("uses no AI: no model, credit or entitlement dependency is resolved", async () => {
    const { c, ai } = container()
    await get(c, viewer)
    await set(c, manager, { specialists: { finance: { display_name: "Omar" } } })
    expect(ai.calls).toBe(0)
  })
})

describe("specialist identity: one-time migration of names stored in the app (only_if_default)", () => {
  it("applies names where Core has no customised name", async () => {
    const { c, audits } = container()
    const r = await set(c, manager, { only_if_default: true, if_revision: 0, specialists: { finance: { display_name: "Omar" }, sales: { display_name: "Huda" } } })
    expect(r.data).toMatchObject({ applied: ["finance", "sales"], skipped: [], revision: 1 })
    expect(audits.find((a) => a.capability === "office.personalisation.changed")).toMatchObject({ input_redacted: { source: "app_migration" } })
  })

  it("skips specialists Core already customised, so a newer Core name is never overwritten", async () => {
    const { c } = container()
    await set(c, owner, { specialists: { finance: { display_name: "Yusuf" }, sales: { display_name: "Huda" } } })
    const r = await set(c, manager, { only_if_default: true, specialists: { finance: { display_name: "Omar" }, sales: { display_name: "Sara B" } } })
    expect(r.data).toMatchObject({ applied: [], skipped: [{ key: "finance", reason: "core_customised" }, { key: "sales", reason: "core_customised" }], revision: 1 })
    expect(r.data.identities.find((x: any) => x.key === "finance").display_name).toBe("Yusuf")
  })

  it("mixes applied and skipped atomically in one request, and respects if_revision", async () => {
    const { c, settings } = container()
    await set(c, owner, { specialists: { finance: { display_name: "Yusuf" } } })
    expect((await set(c, manager, { only_if_default: true, if_revision: 0, specialists: { sales: { display_name: "Huda" } } })).error.code).toBe("conflict")
    const r = await set(c, manager, { only_if_default: true, if_revision: 1, specialists: { finance: { display_name: "Omar" }, sales: { display_name: "Huda" }, support: { display_name: "Layla", palette: { accessory: "headset" } } } })
    expect(r.data).toMatchObject({ applied: ["sales", "support"], skipped: [{ key: "finance", reason: "core_customised" }], revision: 2 })
    expect(settings[0].office.specialists).toEqual({ finance: { display_name: "Yusuf" }, sales: { display_name: "Huda" }, support: { display_name: "Layla", palette: { accessory: "headset" } } })
    // Restores (null) are not part of a migration.
    expect((await set(c, manager, { only_if_default: true, specialists: { sales: null } })).error.code).toBe("invalid_input")
  })
})
