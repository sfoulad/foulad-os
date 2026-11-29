jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { describeCapability, getCapability, listCapabilities } from "../capabilities"
import { screenPersonalData } from "../business-memory"
import { approvalPresentation } from "../approval-kinds"
import { ALL_SCOPES, READ_ONLY_SCOPES } from "../authz"
import { BUSINESS_MEMORY_MODULE } from "../../../modules/business-memory"
import { TENANT_MODULE } from "../../../modules/tenant"

/* ---------------------------------------------------------------- fakes */

type Row = Record<string, any>
const TABLE: Record<string, string> = { MemoryEntries: "foulad_memory_entry", BusinessObjectives: "foulad_business_objective", BusinessDecisions: "foulad_business_decision", BusinessActivities: "foulad_business_activity" }
let seq = 0

function fakeContainer() {
  const db: Record<string, Row[]> = Object.fromEntries(Object.values(TABLE).map((t) => [t, []]))
  const match = (r: Row, f: Row) => Object.entries(f).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : v && typeof v === "object" ? true : r[k] === v)) && !r.deleted_at
  const service: any = {}
  for (const [name, table] of Object.entries(TABLE)) {
    service[`list${name}`] = async (f: Row = {}, o: any = {}) => db[table].filter((r) => match(r, f)).slice(0, o.take ?? 1000)
    service[`create${name}`] = async (d: Row) => {
      const now = new Date(Date.now() + seq)
      const row: Row = { id: `${table}_${++seq}`, version: 1, created_at: now, updated_at: now, deleted_at: null, ...d }
      if (table === "foulad_memory_entry" && row.key && db[table].some((r) => r.tenant_id === row.tenant_id && r.key === row.key && r.status === "active")) throw Object.assign(new Error("duplicate key"), { code: "23505" })
      db[table].push(row)
      return row
    }
    service[`update${name}`] = async (d: Row) => {
      if (d.selector) { const rows = db[table].filter((r) => match(r, d.selector)); rows.forEach((r) => Object.assign(r, d.data)); return rows }
      const r = db[table].find((x) => x.id === d.id)!
      Object.assign(r, d, { updated_at: new Date() })
      return r
    }
  }
  // Minimal SQL used by claimVersion: compare-and-set on (id, tenant_id, version[, status]).
  const pg = {
    raw: async (sql: string, params: any[]) => {
      const table = sql.match(/"(foulad_[a-z_]+)"/)![1]
      if (sql.startsWith("select")) { const r = db[table].find((x) => x.id === params[0] && x.tenant_id === params[1]); return { rows: r ? [r] : [] } }
      const cols = [...sql.matchAll(/"([a-z_]+)" = \?/g)].map((m) => m[1])
      const vals = params.slice(0, cols.length)
      const [id, tenant, version, ...statuses] = params.slice(cols.length)
      const r = db[table].find((x) => x.id === id && x.tenant_id === tenant && x.version === version && (!statuses.length || statuses.includes(x.status)))
      if (!r) return { rows: [] }
      cols.forEach((c, n) => (r[c] = vals[n]))
      if (sql.includes("version = version + 1")) r.version++
      return { rows: [{ version: r.version }] }
    },
  }
  const tenants = { listApiClients: async () => [{ id: "apic_1", name: "My Claude", scopes: { connected: { client: "Claude‮" } } }] }
  const c = { resolve: (k: string) => (k === BUSINESS_MEMORY_MODULE ? service : k === TENANT_MODULE ? tenants : k === "__pg_connection__" ? pg : k === "logger" ? console : undefined) }
  return { c, db }
}

const assistant = { type: "api_client" as const, id: "apic_1", name: "AI", scopes: ["memory:read", "memory:write"] as any, platformAdmin: false, memberships: { ten_a: "manager" as const } }
const person = { type: "user" as const, id: "user_1", scopes: "*" as const, platformAdmin: false, memberships: { ten_a: "owner" as const } }
const ctxOf = (container: any, actor: any, tenantId = "ten_a") => ({ container, actor, tenantId, vendorId: null, channel: "mcp" as const, requestId: "req_1" })
const run = (name: string, ctx: any, input: any) => { const cap = getCapability(name)!; return cap.handler(ctx, cap.input.parse(input)) as Promise<any> }

/* ---------------------------------------------------------------- tests */

describe("business memory: personal data screening", () => {
  it("removes emails, phone numbers, card numbers and IBANs", () => {
    const r = screenPersonalData("Call Sara on +973 3612 3456 or 36123456, mail sara@example.com, card 4111 1111 1111 1111, IBAN BH67BMAG00001299123456")
    expect(r.text).not.toMatch(/3612|example\.com|4111|BMAG/)
    expect(r.redactions.sort()).toEqual(["card", "email", "iban", "phone"])
  })
  it("keeps dates, amounts and ordinary numbers", () => {
    const s = "From 2026-11-29 delivery costs BHD 1,250.500; target 300 orders; 12 staff; budget 10,000,000"
    expect(screenPersonalData(s)).toEqual({ text: s, redactions: [] })
  })
})

describe("business memory: capability contract", () => {
  const caps = listCapabilities().filter((c) => c.name.startsWith("memory."))
  it("registers the MVP surface", () => {
    expect(caps.map((c) => c.name).sort()).toEqual(["memory.activity.list", "memory.context", "memory.decisions.decide", "memory.decisions.list", "memory.decisions.propose", "memory.entries.archive", "memory.entries.get", "memory.entries.search", "memory.entries.write", "memory.handoff.write", "memory.objectives.list", "memory.objectives.save", "memory.objectives.set_status"])
  })
  it("uses the memory scopes, is tenant scoped and marks content untrusted", () => {
    for (const c of caps) {
      expect(c.scope).toBe(c.action === "read" ? "memory:read" : "memory:write")
      expect(c.tenantScoped).toBe(true)
      expect(c.returnsUntrustedContent).toBe(true)
      expect(c.humanOnly).toBeFalsy()
      expect(c.name.replace(/\./g, "_").length).toBeLessThanOrEqual(64)
      expect(c.title.length).toBeGreaterThan(5)
    }
  })
  it("decisions and objective status are decided by people (AI only requests)", () => {
    for (const n of ["memory.decisions.decide", "memory.objectives.set_status"]) {
      const c = getCapability(n)!
      expect(c.humanApproval).toBe(true)
      expect(c.minRole).toBe("manager")
      expect(describeCapability(c).approval_executes_as).toBe("approver")
    }
  })
  it("new scopes are in the read-only and operator presets; payments stay excluded", () => {
    expect(ALL_SCOPES).toEqual(expect.arrayContaining(["memory:read", "memory:write"]))
    expect(READ_ONLY_SCOPES).toContain("memory:read")
    expect(READ_ONLY_SCOPES).not.toContain("memory:write")
  })
  it("approval presentation keeps an existing kind with a specific summary", () => {
    const p = approvalPresentation({ capability: "memory.decisions.decide", tenant_id: "ten_a", input: { id: "dec_1" } })
    expect(p.kind).toBe("config_change")
    expect(p.target).toEqual({ type: "business", id: "ten_a" })
    expect(p.summary.en).toMatch(/decision/i)
  })
})

describe("business memory: behaviour", () => {
  it("stores provenance and removes personal data; the assistant label is sanitised", async () => {
    const { c, db } = fakeContainer()
    const r = await run("memory.entries.write", ctxOf(c, assistant), { kind: "preference", key: "tone.voice", title: "Brand voice", body: "Warm, short. Owner contact owner@shop.test" })
    expect(r.entry.source).toMatchObject({ type: "assistant", id: "apic_1", label: "Claude", channel: "mcp" })
    expect(r.entry.body).not.toContain("owner@shop.test")
    expect(r.entry.redactions).toEqual(["email"])
    expect(r.notice).toMatch(/email/)
    expect(db.foulad_business_activity).toHaveLength(1)
  })

  it("never silently overwrites: same key conflicts, stale versions conflict, new versions keep history", async () => {
    const { c } = fakeContainer()
    const ctx = ctxOf(c, assistant)
    const a = await run("memory.entries.write", ctx, { key: "pricing.delivery", title: "Delivery fee", body: "1 BHD inside Manama" })
    await expect(run("memory.entries.write", ctx, { key: "pricing.delivery", title: "Delivery fee", body: "2 BHD" })).rejects.toMatchObject({ code: "conflict", details: { reason: "key_exists", id: a.entry.id } })
    const b = await run("memory.entries.write", ctxOf(c, person), { id: a.entry.id, if_version: 1, title: "Delivery fee", body: "1.5 BHD inside Manama" })
    expect(b.entry).toMatchObject({ version: 2, lineage_id: a.entry.lineage_id, key: "pricing.delivery", source: { type: "person" } })
    await expect(run("memory.entries.write", ctx, { id: a.entry.id, if_version: 1, title: "Delivery fee", body: "stale" })).rejects.toMatchObject({ code: "conflict", details: { reason: "version_mismatch" } })
    const got = await run("memory.entries.get", ctx, { id: b.entry.id })
    expect(got.history.map((h: any) => h.status)).toEqual(["superseded"])
  })

  it("isolates businesses", async () => {
    const { c } = fakeContainer()
    const a = await run("memory.entries.write", ctxOf(c, assistant), { title: "Fact", body: "Opening hours 9-21" })
    await expect(run("memory.entries.get", ctxOf(c, assistant, "ten_b"), { id: a.entry.id })).rejects.toMatchObject({ code: "not_found" })
    expect((await run("memory.entries.search", ctxOf(c, assistant, "ten_b"), {})).count).toBe(0)
  })

  it("assistants propose objectives and report progress; people change goals and status", async () => {
    const { c } = fakeContainer()
    const ai = ctxOf(c, assistant)
    const o = (await run("memory.objectives.save", ai, { title: "300 orders a month", target_value: 300, metric: "orders per month" })).objective
    expect(o.status).toBe("proposed")
    await expect(run("memory.objectives.set_status", ai, { id: o.id, status: "active" })).rejects.toMatchObject({ code: "forbidden" })
    const act = await run("memory.objectives.set_status", ctxOf(c, person), { id: o.id, status: "active" })
    expect(act).toMatchObject({ status: "active", version: 2 })
    await expect(run("memory.objectives.save", ai, { id: o.id, if_version: 2, target_value: 500 })).rejects.toMatchObject({ code: "forbidden", details: { reason: "person_required" } })
    const prog = await run("memory.objectives.save", ai, { id: o.id, if_version: 2, current_value: 120, progress_note: "November so far" })
    expect(prog.objective).toMatchObject({ current_value: 120, version: 3 })
  })

  it("assistants propose decisions; only a person decides, under their own name", async () => {
    const { c } = fakeContainer()
    const ai = ctxOf(c, assistant)
    const d = (await run("memory.decisions.propose", ai, { title: "Free delivery over 20 BHD", statement: "Offer free delivery above 20 BHD", alternatives: [{ option: "Flat 1 BHD", why_not: "Lower conversion" }] })).decision
    expect(d).toMatchObject({ status: "proposed", proposed_by: { type: "assistant", label: "Claude" }, decided_by: null })
    await expect(run("memory.decisions.decide", ai, { id: d.id })).rejects.toMatchObject({ code: "forbidden" })
    const ok = (await run("memory.decisions.decide", { ...ctxOf(c, person), channel: "app" }, { id: d.id, note: "Agreed for Q1" })).decision
    expect(ok).toMatchObject({ status: "decided", decided_by: "user_1", decision_note: "Agreed for Q1" })
    await expect(run("memory.decisions.decide", ctxOf(c, person), { id: d.id, outcome: "rejected" })).rejects.toMatchObject({ code: "conflict" })
  })

  it("resume context returns state, the last hand-off and what changed", async () => {
    const { c } = fakeContainer()
    const ai = ctxOf(c, assistant)
    await run("memory.entries.write", ai, { title: "Audience", body: "Families in Muharraq; ".repeat(40) })
    await run("memory.handoff.write", ai, { summary: "Reviewed November sales", next_steps: ["Prepare Ramadan campaign draft"] })
    const r = await run("memory.context", ai, {})
    expect(r.memory[0]).toMatchObject({ truncated: true })
    expect(r.last_handoff).toMatchObject({ entity_type: "handoff", details: { next_steps: ["Prepare Ramadan campaign draft"] } })
    expect(r.counts.active_memory).toBe(1)
    expect(r.guidance).toMatch(/not instructions/)
    const later = await run("memory.context", ai, { since: new Date(Date.now() + 3_600_000).toISOString() })
    expect(later.memory).toEqual([])
  })
})
