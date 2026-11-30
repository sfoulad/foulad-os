import { actionRefOf, apnsPayload, enrich, prominenceOf, resolveNotificationActions, senderFrom, targetOf, TARGETS, threadIdOf } from "../notification-meta"
import { inboxItems, MarkBody, markNotifications } from "../notification-inbox"
import { notifyUsers } from "../push"
import { APP_ACCESS_MODULE } from "../../../modules/app-access"
import { BUSINESS_MEMORY_MODULE } from "../../../modules/business-memory"

/** In-memory app-access service: enough of MedusaService's filter semantics for the inbox. */
function fakeAccess(rows: any[] = []) {
  const match = (r: any, f: Record<string, any>) =>
    Object.entries(f).every(([k, v]) => {
      if (Array.isArray(v)) return v.includes(r[k])
      if (v === null) return r[k] === null || r[k] === undefined
      if (v && typeof v === "object" && "$ne" in v) return v.$ne === null ? r[k] !== null && r[k] !== undefined : r[k] !== v.$ne
      if (v && typeof v === "object" && "$lt" in v) return new Date(r[k]).getTime() < new Date(v.$lt).getTime()
      return r[k] === v
    })
  let seq = rows.length
  return {
    rows,
    listAppNotifications: async (f: any, o: any = {}) => rows.filter((r) => match(r, f)).slice(0, o.take ?? 1e9),
    updateAppNotifications: async (u: any[]) => { for (const x of u) Object.assign(rows.find((r) => r.id === x.id), x) },
    createAppNotifications: async (list: any[]) => { for (const x of list) rows.push({ id: `ntf_${++seq}`, read_at: null, created_at: new Date(), ...x }) },
    listPushDevices: async () => [],
  }
}
function container(access: any, office: any = {}) {
  const logs: string[] = []
  return {
    logs,
    resolve: (k: string) => {
      if (k === APP_ACCESS_MODULE) return access
      if (k === BUSINESS_MEMORY_MODULE) return { listWorkspaceSettings: async () => [{ office }] }
      if (k === "logger") return { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) }
      if (k === "user") return { retrieveUser: async () => ({ id: "u", metadata: {} }) }
      throw new Error(`unexpected ${k}`)
    },
  }
}

describe("notification prominence (CORE-105)", () => {
  it.each([
    [{ type: "approval", approval_id: "apr_1" }, "info", true],
    [{ type: "api_client_consent", api_client_id: "cl_1", tenant_id: "t1" }, "info", true],
    [{ type: "verification_review", tenant_id: "t1" }, "info", true],
    [{ type: "application", event: "created", application_id: "app_1" }, "info", true],
    [{ type: "application", event: "decided", application_id: "app_1" }, "info", false],
    [{ type: "business_verification", tenant_id: "t1", status: "info_required" }, "warning", true],
    [{ type: "business_verification", tenant_id: "t1", status: "expiring_soon" }, "warning", false],
    [{ type: "business_verification", tenant_id: "t1", status: "suspended" }, "critical", false],
    [{ type: "business_verification", tenant_id: "t1", status: "revoked" }, "critical", false],
    [{ type: "business_verification", tenant_id: "t1", status: "verified" }, "info", false],
    [{ type: "account_security", event: "phone_changed" }, "critical", false],
    [{ type: "platform_alert", alert: "email_budget" }, "critical", false],
    [{ type: "order", order_id: "o1" }, "info", false],
    [{ type: "general" }, "info", false],
  ])("%j -> %s, requires_action %s", (data, severity, requiresAction) => {
    expect(prominenceOf(data)).toEqual({ severity, requires_action: requiresAction })
  })

  it("callers can override severity and requires_action", async () => {
    const e = await enrich(container(fakeAccess()), { title: "t", body: "b", data: { type: "order", order_id: "o1", tenant_id: "t1" }, severity: "critical", requires_action: true })
    expect(e).toMatchObject({ severity: "critical", requires_action: true })
    const off = await enrich(container(fakeAccess()), { title: "t", body: "b", data: { type: "approval", approval_id: "a1", tenant_id: "t1" }, requires_action: false })
    expect(off).toMatchObject({ requires_action: false, action_ref: null })
  })

  it("every type has a target; ids come from the data", () => {
    expect(targetOf({ type: "approval", approval_id: "apr_1" })).toEqual({ kind: "approval", id: "apr_1" })
    expect(targetOf({ type: "order", order_id: "order_1" })).toEqual({ kind: "order", id: "order_1" })
    expect(targetOf({ type: "business_verification", tenant_id: "t1" })).toEqual({ kind: "business_verification", id: "t1" })
    expect(targetOf({ type: "account_security" })).toEqual({ kind: "account_security", id: null })
    expect(targetOf({ type: "something_new" })).toEqual({ kind: "inbox", id: null })
    expect(Object.keys(TARGETS).sort()).toEqual(["account_security", "ai_connection", "api_client_consent", "application", "approval", "booking", "business_review", "business_verification", "general", "onboarding", "order", "platform_alert", "qa_monitoring", "verification_review"])
  })

  it("action refs identify the pending decision", () => {
    expect(actionRefOf({ type: "approval", approval_id: "apr_1" })).toBe("approval:apr_1")
    expect(actionRefOf({ type: "api_client_consent", api_client_id: "c1", tenant_id: "t1" })).toBe("api_client_consent:c1:t1")
    expect(actionRefOf({ type: "order", order_id: "o" })).toBeNull()
  })
})

describe("grouping keys: tenant_id, sender, thread-id", () => {
  it("thread-id is <tenant_id or account>.<specialist or general>", () => {
    expect(threadIdOf("ten_1", "finance")).toBe("ten_1.finance")
    expect(threadIdOf(null, null)).toBe("account.general")
    expect(threadIdOf(null, "manager")).toBe("account.manager")
  })

  it("APNs payload carries thread-id, tenant_id, sender, target and prominence; never a flat display_name", async () => {
    const c = container(fakeAccess(), { specialists: { finance: { display_name: "Huda" } } })
    const e = await enrich(c, { title: "Approval needed", body: "Refund", data: { type: "approval", approval_id: "apr_1", tenant_id: "ten_1", specialist: "finance", display_name: "Spoof" } })
    const p: any = apnsPayload(e)
    expect(p.aps).toEqual({ alert: { title: "Approval needed", body: "Refund" }, sound: "default", "thread-id": "ten_1.finance" })
    expect(p).toMatchObject({ type: "approval", tenant_id: "ten_1", specialist: "finance", severity: "info", requires_action: true, target: { kind: "approval", id: "apr_1" } })
    expect(p.sender).toMatchObject({ key: "finance", display_name: "Huda", role: { en: "Finance & Payments", ar: "المالية" }, avatar_ref: expect.stringMatching(/^look:v1:/) })
    expect(p.sender.specialist_id).toMatch(/^spc_/)
    expect("display_name" in p).toBe(false)
    expect("display_name" in e.data).toBe(false)
  })

  it("account-level notifications: tenant_id null, Sedra as sender, thread account.general", async () => {
    const e = await enrich(container(fakeAccess()), { title: "Phone changed", body: "b", data: { type: "account_security", event: "phone_changed" } })
    const p: any = apnsPayload(e)
    expect(p.tenant_id).toBeNull()
    expect(p.aps["thread-id"]).toBe("account.general")
    expect(p.sender).toEqual({ key: "general", display_name: "Sedra", role: { en: "Sedra", ar: "سدرة" }, avatar_ref: null, name: { en: "Sedra", ar: "سدرة" }, specialist_id: null })
    expect(p.severity).toBe("critical")
  })

  it("sender from the registry uses defaults without a business", () => {
    expect(senderFrom("sales", null)).toMatchObject({ key: "sales", display_name: "Sara", role: { en: "Sales & Orders" }, specialist_id: null })
    expect(senderFrom("nope", "t1").key).toBe("general")
  })

  it("notifyUsers stores grouping and prominence columns on every inbox row", async () => {
    const access = fakeAccess()
    await notifyUsers(container(access), ["u1", "u2"], { title: "t", body: "b", data: { type: "approval", approval_id: "apr_9", tenant_id: "ten_1", capability: "orders.refund" } })
    expect(access.rows).toHaveLength(2)
    for (const r of access.rows) {
      expect(r).toMatchObject({ tenant_id: "ten_1", specialist: "finance", severity: "info", requires_action: true, action_ref: "approval:apr_9", type: "approval" })
      expect(r.data.sender.key).toBe("finance")
      expect(r.data.target).toEqual({ kind: "approval", id: "apr_9" })
    }
  })
})

describe("inbox marking and isolation", () => {
  const rows = () => [
    { id: "n1", user_id: "me", tenant_id: "t1", specialist: "finance", read_at: null, created_at: new Date("2026-11-01") },
    { id: "n2", user_id: "me", tenant_id: "t1", specialist: "sales", read_at: null, created_at: new Date("2026-11-20") },
    { id: "n3", user_id: "me", tenant_id: null, specialist: null, read_at: new Date(), created_at: new Date("2026-11-10") },
    { id: "x1", user_id: "other", tenant_id: "t1", specialist: "finance", read_at: null, created_at: new Date("2026-11-01") },
  ]

  it("ids of another person's notifications are ignored", async () => {
    const access = fakeAccess(rows())
    const n = await markNotifications(container(access), "me", MarkBody.parse({ ids: ["x1", "n1"] }), true)
    expect(n).toBe(1)
    expect(access.rows.find((r) => r.id === "x1").read_at).toBeNull()
  })

  it("marks read by filter (tenant, specialist, before) within the caller's own rows", async () => {
    const access = fakeAccess(rows())
    expect(await markNotifications(container(access), "me", MarkBody.parse({ tenant_id: "t1", specialist: "finance" }), true)).toBe(1)
    expect(access.rows.find((r) => r.id === "x1").read_at).toBeNull()
    expect(await markNotifications(container(access), "me", MarkBody.parse({ before: "2026-11-30T00:00:00Z" }), true)).toBe(1) // n2
    expect(access.rows.filter((r) => r.user_id === "me").every((r) => r.read_at)).toBe(true)
  })

  it("marks unread by ids and by filter (account-level, general)", async () => {
    const access = fakeAccess(rows())
    expect(await markNotifications(container(access), "me", MarkBody.parse({ tenant_id: "account", specialist: "general" }), false)).toBe(1)
    expect(access.rows.find((r) => r.id === "n3").read_at).toBeNull()
    await markNotifications(container(access), "me", MarkBody.parse({ all: true }), true)
    expect(await markNotifications(container(access), "me", MarkBody.parse({ ids: ["n1", "x1"] }), false)).toBe(1)
  })

  it("requires ids, all or a filter; rejects unknown fields and specialists", () => {
    expect(MarkBody.safeParse({}).success).toBe(false)
    expect(MarkBody.safeParse({ user_id: "other", all: true }).success).toBe(false)
    expect(MarkBody.safeParse({ specialist: "ceo" }).success).toBe(false)
    expect(MarkBody.safeParse({ ids: ["n1"] }).success).toBe(true)
    expect(MarkBody.safeParse({ tenant_id: null }).success).toBe(true)
  })
})

describe("resolution clears requires_action", () => {
  it("stamps action_resolved_at on the matching unresolved rows only", async () => {
    const access = fakeAccess([
      { id: "a", action_ref: "approval:apr_1", requires_action: true, action_resolved_at: null },
      { id: "b", action_ref: "approval:apr_2", requires_action: true, action_resolved_at: null },
    ])
    expect(await resolveNotificationActions(container(access), ["approval:apr_1"])).toBe(1)
    expect(access.rows[0]).toMatchObject({ requires_action: false, action_resolved_at: expect.any(Date) })
    expect(access.rows[1]).toMatchObject({ requires_action: true, action_resolved_at: null })
  })

  it("inbox items report requires_action false once resolved and fill sender/target for older rows", async () => {
    const items = await inboxItems(container(fakeAccess()), [
      { id: "n1", type: "approval", title: "t", body: "b", tenant_id: "t1", specialist: null, data: { type: "approval", approval_id: "a1", specialist: "finance", display_name: "Flat" }, requires_action: true, action_resolved_at: new Date(), created_at: new Date(), read_at: null },
    ])
    expect(items[0]).toMatchObject({ requires_action: false, specialist: "finance", severity: "info", target: { kind: "approval", id: "a1" } })
    expect(items[0].data.sender.key).toBe("finance")
    expect("display_name" in items[0].data).toBe(false)
  })
})
