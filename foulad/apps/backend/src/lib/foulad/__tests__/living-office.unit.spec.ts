jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { getCapability } from "../capabilities"
import { materializeDue, sweepConditions } from "../capabilities/office"
import { APP_STATES, LEASE_FACTOR, STATUS_OF, lifecycleOf, nextOccurrence, officeState, parseRrule } from "../office"
import { MemoryLedgerStore } from "../native-ai/ledger"
import { assistant, ctxOf, fakeClock, fakeContainer, person, run } from "./business-memory-fakes"

/**
 * Living Office contracts on Core's existing assignment model (docs/living-office-contracts.md): one model, app-facing
 * states exactly as Sedra-Apple confirmed, events only from real records, native work gated to allow-listed internal
 * test businesses.
 */
const MIN = 60_000
const OPEN = { enabled: true, allowed_tenants: ["ten_a"], period_credit_usd_e4: 1_000_000 }
const sedraAi = (c: any) => ({ ...ctxOf(c, { ...assistant, id: "apic_sedra", name: "Sedra assistant", memberships: { ten_a: "manager" } }), channel: "sedra_ai" })
const manager = (c: any) => ({ ...ctxOf(c, person), channel: "app" })

function setup(o: { control?: any; clients?: any[]; tenant?: any; approvals?: any[] } = {}) {
  const clock = fakeClock()
  const ledger = new MemoryLedgerStore(o.control ?? OPEN)
  const f = fakeContainer({ clock, ledger, clients: o.clients, tenant: o.tenant, approvals: o.approvals })
  return { ...f, ledger, clock }
}
let env: string | undefined
beforeEach(() => { env = process.env.SEDRA_NATIVE_AI; process.env.SEDRA_NATIVE_AI = "enabled" })
afterEach(() => { if (env === undefined) delete process.env.SEDRA_NATIVE_AI; else process.env.SEDRA_NATIVE_AI = env })

const assign = (c: any, extra: any = {}) => run("office.assignments.create", manager(c), { specialist: "finance", instruction: "Prepare the weekly cash summary", kind: "report", ...extra }).then((r) => r.assignment)

describe("living office: one model, mapped states", () => {
  it("maps the detailed lifecycle onto the stored status and reads legacy rows compatibly", () => {
    expect(STATUS_OF).toEqual({ queued: "todo", started: "in_progress", in_progress: "in_progress", waiting_approval: "blocked", blocked: "blocked", failed: "blocked", completed: "done", cancelled: "cancelled" })
    expect(lifecycleOf({ status: "done" })).toBe("completed")
    expect(lifecycleOf({ status: "todo", lifecycle: null })).toBe("queued")
    // A legacy status change wins over a stale lifecycle.
    expect(lifecycleOf({ status: "in_progress", lifecycle: "failed" })).toBe("in_progress")
    expect(lifecycleOf({ status: "blocked", lifecycle: "failed" })).toBe("failed")
  })

  it("memory.assignments.save keeps working and exposes the lifecycle additively", async () => {
    const { c } = setup()
    const ai = ctxOf(c, assistant)
    const a = (await run("memory.assignments.save", ai, { title: "Check stock levels", executor: "assistant" })).assignment
    expect(a).toMatchObject({ lifecycle: "queued", execution_mode: "external_assistant", specialist: null })
    const b = (await run("memory.assignments.save", ai, { id: a.id, if_version: a.version, status: "blocked", blocker: "Supplier list missing" })).assignment
    expect(b).toMatchObject({ status: "blocked", lifecycle: "blocked" })
  })

  it("emits only Sedra-Apple's state strings", () => {
    const now = Date.now()
    const base = { status: "in_progress", lifecycle: "in_progress", execution_mode: "sedra_ai", last_report_at: new Date(now), started_at: new Date(now), kind: "report" }
    for (const a of [base, { ...base, last_report_at: new Date(now - 6 * MIN) }, { ...base, last_report_at: new Date(now - 16 * MIN) }, { ...base, started_at: new Date(now - 31 * MIN) }, { status: "cancelled", lifecycle: "cancelled" }]) {
      expect(APP_STATES).toContain(officeState(a, now).state)
    }
  })
})

describe("living office: native assignments are gated", () => {
  it("is unavailable unless the environment, the kill switch and the allow-list all allow it", async () => {
    delete process.env.SEDRA_NATIVE_AI
    const s1 = setup()
    await expect(assign(s1.c)).rejects.toMatchObject({ code: "forbidden", details: { reason: "native_ai_unavailable", detail: "disabled_by_environment" } })
    process.env.SEDRA_NATIVE_AI = "enabled"
    await expect(assign(setup({ control: { ...OPEN, enabled: false } }).c)).rejects.toMatchObject({ details: { detail: "disabled" } })
    await expect(assign(setup({ control: { ...OPEN, allowed_tenants: [] } }).c)).rejects.toMatchObject({ details: { detail: "not_allowed" } })
    await expect(assign(setup({ tenant: { handle: "real-shop" } }).c)).rejects.toMatchObject({ details: { detail: "not_test_business" } })
    await expect(assign(setup({ control: { ...OPEN, suspended_at: new Date() } }).c)).rejects.toMatchObject({ details: { reason: "ai_budget_suspended" } })
  })

  it("reports assign_work only to managers of allow-listed test businesses", async () => {
    const on = setup()
    expect((await run("office.feed", manager(on.c), {})).capabilities.assign_work).toBe(true)
    expect((await run("office.feed", ctxOf(on.c, assistant), {})).capabilities.assign_work).toBe(false)
    const off = setup({ control: { ...OPEN, allowed_tenants: [] } })
    const feed = await run("office.feed", manager(off.c), {})
    expect(feed.capabilities.assign_work).toBe(false)
    expect(feed.ai_execution).toEqual({ available: false, reason: "not_allowed" })
  })

  it("creates a queued sedra_ai assignment with a real feed event, and enforces budget and plan limits", async () => {
    const s = setup()
    const a = await assign(s.c)
    expect(a).toMatchObject({ state: "queued", lifecycle: "queued", status: "todo", specialist: "finance", execution_mode: "sedra_ai", source: "sedra_ai", started_at: null, last_heartbeat_at: null, expected_duration_s: null })
    const feed = await run("office.feed", manager(s.c), {})
    expect(feed.events.map((e: any) => [e.type, e.source, e.specialist])).toEqual([["assignment.queued", "sedra_ai", "finance"]])
    expect(feed.specialists.find((x: any) => x.key === "finance").counts.queued).toBe(1)
    await expect(assign(setup({ control: { ...OPEN, tenant_ceiling_usd_e4: 10 } }).c)).rejects.toMatchObject({ details: { reason: "ai_budget_exhausted" } })
    const full = setup()
    for (let n = 0; n < 20; n++) await assign(full.c)
    await expect(assign(full.c)).rejects.toMatchObject({ details: { reason: "plan_limit_reached" } })
  })

  it("is people-only (assistants plan work with memory.assignments.save)", () => {
    for (const n of ["office.assignments.create", "office.assignments.cancel", "office.assignments.retry", "office.personalisation.set"]) expect(getCapability(n)!.humanOnly).toBe(true)
    expect(getCapability("office.assignments.create")!.minRole).toBe("manager")
  })
})

describe("living office: lifecycle reporting", () => {
  it("runs started -> progress -> waiting_approval -> completed with evidence, as sedra_ai events", async () => {
    const s = setup({ approvals: [{ id: "apr_1", tenant_id: "ten_a", status: "pending" }] })
    const a = await assign(s.c)
    const ai = sedraAi(s.c)
    let r = (await run("office.assignment.report", ai, { id: a.id, event: "started", expected_minutes: 20 })).assignment
    expect(r).toMatchObject({ state: "started", status: "in_progress", expected_duration_s: 1200 })
    expect(r.started_at).toBe(r.last_heartbeat_at)
    r = (await run("office.assignment.report", ai, { id: a.id, event: "progress", progress: 40, note: "Pulled November payments" })).assignment
    expect(r).toMatchObject({ state: "in_progress", progress: 40 })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "waiting_approval" })).rejects.toMatchObject({ details: { reason: "approval_required" } })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "waiting_approval", approval_id: "apr_x" })).rejects.toMatchObject({ details: { reason: "unknown_approval" } })
    r = (await run("office.assignment.report", ai, { id: a.id, event: "waiting_approval", approval_id: "apr_1" })).assignment
    expect(r).toMatchObject({ state: "waiting_approval", status: "blocked", blocker: "Waiting for your approval" })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "completed" })).rejects.toMatchObject({ details: { reason: "evidence_required" } })
    r = (await run("office.assignment.report", ai, { id: a.id, event: "completed", note: "Summary saved", refs: [{ type: "memory", id: "mem_1" }] })).assignment
    expect(r).toMatchObject({ state: "completed", status: "done", progress: 100, result_note: "Summary saved" })
    const feed = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(feed.events.map((e: any) => e.type)).toEqual(["assignment.queued", "assignment.started", "assignment.progress", "assignment.waiting_approval", "assignment.completed"])
    expect(new Set(feed.events.map((e: any) => e.source))).toEqual(new Set(["sedra_ai"]))
    expect(feed.events[1]).toMatchObject({ origin: "assistant", actor: { label: "Sedra assistant" } })
  })

  it("lets an external assistant report only its own work, and never Sedra AI work", async () => {
    const s = setup()
    const ai = ctxOf(s.c, assistant)
    const mine = (await run("memory.assignments.save", ai, { title: "Draft product copy", executor: "assistant", assignee: { type: "assistant", id: "apic_1" } })).assignment
    const theirs = (await run("memory.assignments.save", ai, { title: "Other", executor: "assistant", assignee: { type: "assistant", id: "apic_2" } })).assignment
    await run("office.assignment.report", ai, { id: mine.id, event: "started" })
    await expect(run("office.assignment.report", ai, { id: theirs.id, event: "started" })).rejects.toMatchObject({ details: { reason: "not_executor" } })
    const native = await assign(s.c)
    await expect(run("office.assignment.report", ai, { id: native.id, event: "started" })).rejects.toMatchObject({ details: { reason: "not_executor" } })
    const feed = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(feed.events.find((e: any) => e.type === "assignment.started")).toMatchObject({ source: "assistant", origin: "assistant" })
  })

  it("failed is final for the executor: no automatic retry, a person retries with a reason", async () => {
    const s = setup()
    const a = await assign(s.c)
    const ai = sedraAi(s.c)
    await run("office.assignment.report", ai, { id: a.id, event: "started" })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "failed" })).rejects.toMatchObject({ details: { reason: "note_required" } })
    await run("office.assignment.report", ai, { id: a.id, event: "failed", note: "The sales report timed out" })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "started" })).rejects.toMatchObject({ code: "conflict", details: { reason: "retry_requires_person" } })
    expect(() => run("office.assignments.retry", manager(s.c), { id: a.id })).toThrow(/reason/) // reason is required
    const r = (await run("office.assignments.retry", manager(s.c), { id: a.id, reason: "Report service is back" })).assignment
    expect(r).toMatchObject({ state: "queued", retry_count: 1, blocker: null })
    await expect(run("office.assignments.retry", manager(s.c), { id: a.id, reason: "again" })).rejects.toMatchObject({ code: "conflict", details: { reason: "retry_not_allowed", state: "queued" } })
  })

  it("cancel closes it and stops a recurring schedule", async () => {
    const s = setup()
    const t = await assign(s.c, { schedule: { rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=0", timezone: "Asia/Bahrain" } })
    expect(t).toMatchObject({ recurring: true, state: "queued" })
    expect(t.next_run_at).toBeTruthy()
    const r = (await run("office.assignments.cancel", manager(s.c), { id: t.id, reason: "No longer needed" })).assignment
    expect(r).toMatchObject({ state: "cancelled", next_run_at: null })
    await expect(run("office.assignments.cancel", manager(s.c), { id: t.id })).rejects.toMatchObject({ code: "conflict" })
  })
})

describe("living office: heartbeat and execution conditions", () => {
  it("heartbeats renew liveness without feed events or version bumps (duplicates are harmless)", async () => {
    const s = setup()
    const a = await assign(s.c)
    const ai = sedraAi(s.c)
    const started = (await run("office.assignment.report", ai, { id: a.id, event: "started" })).assignment
    for (let n = 0; n < 3; n++) {
      const h = (await run("office.assignment.report", ai, { id: a.id, event: "heartbeat" })).assignment
      expect(h).toMatchObject({ version: started.version, state: "started" })
    }
    const feed = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(feed.events.map((e: any) => e.type)).toEqual(["assignment.queued", "assignment.started"])
  })

  it("duplicate completion is refused and recorded once", async () => {
    const s = setup()
    const a = await assign(s.c)
    const ai = sedraAi(s.c)
    await run("office.assignment.report", ai, { id: a.id, event: "started" })
    await run("office.assignment.report", ai, { id: a.id, event: "completed", note: "Done" })
    await expect(run("office.assignment.report", ai, { id: a.id, event: "completed", note: "Done" })).rejects.toMatchObject({ code: "conflict", details: { reason: "invalid_transition" } })
    const feed = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(feed.events.filter((e: any) => e.type === "assignment.completed")).toHaveLength(1)
  })

  it("derives stalled, disconnected and long_running by the documented rules", () => {
    const t0 = Date.UTC(2026, 10, 30, 9)
    const native = { status: "in_progress", lifecycle: "in_progress", execution_mode: "sedra_ai", kind: "report", started_at: new Date(t0), last_report_at: new Date(t0), lease_expires_at: new Date(t0 + LEASE_FACTOR * 5 * MIN) }
    expect(officeState(native, t0 + 4 * MIN).state).toBe("in_progress")
    expect(officeState(native, t0 + 6 * MIN)).toMatchObject({ state: "stalled", state_since: new Date(t0 + 5 * MIN).toISOString() })
    expect(officeState(native, t0 + 16 * MIN).state).toBe("disconnected") // lease lost
    expect(officeState({ ...native, lease_expires_at: new Date(t0 + MIN) }, t0 + 2 * MIN).state).toBe("disconnected") // released on shutdown
    const beating = { ...native, last_report_at: new Date(t0 + 30 * MIN), lease_expires_at: new Date(t0 + 45 * MIN) }
    expect(officeState(beating, t0 + 31 * MIN)).toMatchObject({ state: "long_running", state_since: new Date(t0 + 30 * MIN).toISOString() })
    const external = { ...native, execution_mode: "external_assistant", lease_expires_at: null }
    expect(officeState(external, t0 + 16 * MIN).state).toBe("stalled") // silence without evidence of loss
    expect(officeState(external, t0 + MIN, { connectionLost: true }).state).toBe("disconnected")
    expect(officeState({ ...native, execution_mode: "person" }, t0 + 999 * MIN).state).toBe("in_progress")
    expect(officeState({ ...native, lifecycle: "waiting_approval", status: "blocked" }, t0 + 999 * MIN).state).toBe("waiting_approval")
    expect(officeState(native, t0 + 6 * MIN, { timeoutMs: 10 * MIN }).state).toBe("in_progress") // configurable
  })

  it("interrupted run: lease lost -> stalled then disconnected, recorded once each, never retried automatically", async () => {
    const s = setup()
    const a = await assign(s.c)
    await run("office.assignment.report", sedraAi(s.c), { id: a.id, event: "started" })
    const startedAt = s.clock.now()
    // The worker process stops: no more heartbeats.
    expect(await sweepConditions(s.c, { now: new Date(startedAt + 6 * MIN) })).toEqual({ stalled: 1, disconnected: 0, long_running: 0 })
    expect(await sweepConditions(s.c, { now: new Date(startedAt + 7 * MIN) })).toEqual({ stalled: 0, disconnected: 0, long_running: 0 })
    expect(await sweepConditions(s.c, { now: new Date(startedAt + 16 * MIN) })).toEqual({ stalled: 0, disconnected: 1, long_running: 0 })
    const row = s.db.foulad_business_assignment.find((x) => x.id === a.id)!
    expect(row).toMatchObject({ lifecycle: "started", condition: "disconnected" })
    expect(row.retry_count ?? 0).toBe(0)
    expect(s.db.foulad_business_assignment).toHaveLength(1) // no automatic re-run
    expect(s.ledger.runs).toHaveLength(0)
    const events = (await run("office.feed", manager(s.c), { cursor: "start" })).events
    expect(events.filter((e: any) => ["assignment.stalled", "assignment.disconnected"].includes(e.type)).map((e: any) => [e.type, e.source, e.origin])).toEqual([["assignment.stalled", "sedra_ai", "system"], ["assignment.disconnected", "sedra_ai", "system"]])
    // A person decides to retry.
    s.clock.freeze(startedAt + 17 * MIN)
    expect((await run("office.assignments.retry", manager(s.c), { id: a.id, reason: "Worker restarted" })).assignment).toMatchObject({ state: "queued", retry_count: 1 })
  })

  it("external assistant: revoked connection -> disconnected; the next report resumes", async () => {
    const s = setup({ clients: [{ id: "apic_1", kind: "ai_assistant", status: "revoked" }, { id: "apic_2", kind: "ai_assistant" }] })
    const ai = ctxOf(s.c, assistant)
    const t = (await run("memory.assignments.save", ai, { title: "Tag products", executor: "assistant", assignee: { type: "assistant", id: "apic_1" } })).assignment
    await run("office.assignment.report", ai, { id: t.id, event: "started" })
    expect(await sweepConditions(s.c)).toMatchObject({ disconnected: 1 })
    expect((await run("office.feed", manager(s.c), {})).specialists[0].assistant).toEqual({ connected: true, sedra_ai: true, external: true })
  })
})

describe("living office: feed contract", () => {
  it("pages events with the stable cursor and only includes Living Office streams", async () => {
    const s = setup()
    await run("memory.entries.write", ctxOf(s.c, person), { title: "Opening hours", body: "9-21" }) // a person's memory edit: not an office event
    for (let n = 0; n < 5; n++) await assign(s.c)
    const seen: string[] = []
    let cursor = "start"
    for (;;) {
      const f = await run("office.feed", manager(s.c), { cursor, limit: 2 })
      seen.push(...f.events.map((e: any) => e.id))
      cursor = f.next_cursor
      if (!f.has_more) break
    }
    expect(seen).toHaveLength(5)
    expect(new Set(seen).size).toBe(5)
    expect((await run("office.feed", manager(s.c), { cursor })).events).toEqual([])
  })

  it("carries the assignment fields Sedra-Apple needs", async () => {
    const s = setup()
    const a = await assign(s.c)
    await run("office.assignment.report", sedraAi(s.c), { id: a.id, event: "started" })
    const f = await run("office.feed", manager(s.c), {})
    const v = f.specialists.find((x: any) => x.key === "finance").assignments[0]
    for (const k of ["id", "state", "lifecycle", "specialist", "started_at", "last_heartbeat_at", "expected_duration_s", "updated_at", "source", "retry_count"]) expect(v).toHaveProperty(k)
    expect(v.expected_duration_s).toBe(30 * 60) // report kind default
    expect(f.heartbeat).toEqual({ timeout_minutes: 5, lease_minutes: 15, expected_minutes_by_kind: expect.any(Object) })
    expect(f.business_time).toMatchObject({ timezone: "Asia/Bahrain" })
  })

  it("personalisation stores names and palette indices from fixed lists only", async () => {
    const s = setup()
    expect(() => run("office.personalisation.set", manager(s.c), { specialists: { finance: { palette: { shirt: 99 } } } })).toThrow(/Too big/)
    await run("office.personalisation.set", manager(s.c), { specialists: { finance: { display_name: "Omar", palette: { shirt: 3 } } }, seasonal_decorations: true })
    const f = await run("office.feed", manager(s.c), {})
    expect(f.specialists.find((x: any) => x.key === "finance")).toMatchObject({ name: "Omar", palette: { shirt: 3 } })
    expect(f.seasonal_decorations).toBe(true)
    await run("office.personalisation.set", manager(s.c), { specialists: { finance: null } })
    expect((await run("office.personalisation.get", manager(s.c), {})).specialists).toEqual({})
  })

  it("ai-usage reports { period, used, cap, unit, state }", async () => {
    const s = setup({ control: { ...OPEN, tenant_ceiling_usd_e4: 100_000 } })
    let u = await run("office.ai_usage", manager(s.c), {})
    expect(u).toMatchObject({ used: 0, cap: 10, unit: "usd", state: "active" })
    expect(u.period).toMatch(/^\d{4}-\d{2}$/)
    s.ledger.runs.push({ id: "r1", tenant_id: "ten_a", period: u.period, purpose: "office_assignment", assignment_id: null, specialist: "finance", trigger_type: "person", trigger_id: null, provider: "fake", model: "fake-model", effort: null, status: "succeeded", reserved_usd_e4: 85_000, actual_usd_e4: 85_000, request_id: null })
    u = await run("office.ai_usage", manager(s.c), {})
    expect(u).toMatchObject({ used: 8.5, state: "warning" })
    s.ledger.ctl.suspended_at = new Date()
    expect(await run("office.ai_usage", manager(s.c), {})).toMatchObject({ state: "suspended", reason: "ai_budget_suspended" })
  })
})

describe("living office: schedules", () => {
  it("parses the supported RRULE subset and rejects the rest", () => {
    expect(parseRrule("FREQ=DAILY;BYHOUR=7;BYMINUTE=0")).toMatchObject({ freq: "DAILY", hour: 7, minute: 0, interval: 1 })
    expect(() => parseRrule("FREQ=HOURLY")).toThrow()
    expect(() => parseRrule("FREQ=DAILY;COUNT=3")).toThrow()
    expect(() => parseRrule("FREQ=DAILY;BYDAY=MO")).toThrow()
  })

  it("computes the next 7:00 business-time occurrence (daily, weekly, monthly)", () => {
    const after = new Date("2026-11-30T05:00:00Z") // 08:00 in Bahrain (UTC+3)
    expect(nextOccurrence({ rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=0", timezone: "Asia/Bahrain" }, after)!.toISOString()).toBe("2026-12-01T04:00:00.000Z")
    expect(nextOccurrence({ rrule: "FREQ=WEEKLY;BYDAY=TH;BYHOUR=7", timezone: "Asia/Bahrain" }, after)!.toISOString()).toBe("2026-12-03T04:00:00.000Z")
    expect(nextOccurrence({ rrule: "FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=7", timezone: "Asia/Bahrain" }, after)!.toISOString()).toBe("2026-12-01T04:00:00.000Z")
    expect(nextOccurrence({ at: "2026-11-29T00:00:00Z", timezone: "Asia/Bahrain" }, after)).toBeNull()
  })

  it("creates due occurrences once, and skips them with an alert when native AI is unavailable", async () => {
    const s = setup()
    const t = await assign(s.c, { schedule: { rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=0", timezone: "Asia/Bahrain" } })
    const due = new Date(new Date(t.next_run_at).getTime() + MIN)
    expect(await materializeDue(s.c, { now: due, available: async () => ({ available: true, reason: null }) })).toEqual({ created: 1, skipped: 0 })
    expect(await materializeDue(s.c, { now: due, available: async () => ({ available: true, reason: null }) })).toEqual({ created: 0, skipped: 0 })
    const occ = s.db.foulad_business_assignment.find((x) => x.recurrence_of === t.id)!
    expect(occ).toMatchObject({ lifecycle: "queued", execution_mode: "sedra_ai", specialist: "finance" })
    const later = new Date(+due + 864e5)
    expect(await materializeDue(s.c, { now: later, available: async () => ({ available: false, reason: "suspended" }) })).toEqual({ created: 0, skipped: 1 })
    const events = (await run("office.feed", manager(s.c), { cursor: "start" })).events
    expect(events.map((e: any) => e.type)).toEqual(["assignment.scheduled", "assignment.queued", "alert.occurrence_skipped"])
    expect(events[2]).toMatchObject({ source: "scheduled_workflow", origin: "system", severity: "warning" })
  })
})

describe("living office: the AI budget only gates sedra_ai work", () => {
  const blocked = [["suspended", { ...OPEN, suspended_at: new Date(), suspended_reason: "credit_ceiling_reached" }], ["exhausted", { ...OPEN, tenant_ceiling_usd_e4: 0 }]] as const

  it.each(blocked)("budget %s: sedra_ai creation and retry are refused with the budget reason", async (_l, control) => {
    const s = setup({ control })
    const reason = _l === "suspended" ? "ai_budget_suspended" : "ai_budget_exhausted"
    await expect(assign(s.c)).rejects.toMatchObject({ details: { reason } })
    expect((await run("office.ai_usage", manager(s.c), {})).state).toBe("suspended")
  })

  it.each(blocked)("budget %s: external assistants keep creating, reporting and completing work normally", async (_l, control) => {
    const s = setup({ control })
    const ai = ctxOf(s.c, assistant)
    const t = (await run("memory.assignments.save", ai, { title: "Update descriptions", executor: "assistant", assignee: { type: "assistant", id: "apic_1" } })).assignment
    await run("office.assignment.report", ai, { id: t.id, event: "started" })
    await run("office.assignment.report", ai, { id: t.id, event: "progress", progress: 50, note: "Half done" })
    const done = (await run("office.assignment.report", ai, { id: t.id, event: "completed", note: "12 descriptions updated" })).assignment
    expect(done).toMatchObject({ state: "completed", source: "assistant" })
    const f = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(f.events.map((e: any) => [e.type, e.source])).toEqual([["assignment.queued", "assistant"], ["assignment.started", "assistant"], ["assignment.progress", "assistant"], ["assignment.completed", "assistant"]])
    expect(f.specialists[0].assistant.external).toBe(true)
  })

  it.each(blocked)("budget %s: deterministic workflow schedules keep running; only sedra_ai occurrences are skipped", async (_l, control) => {
    const s = setup({ control })
    const t0 = new Date("2026-11-30T03:00:00Z")
    const wf = await s.c.resolve("foulad_business_memory").createBusinessAssignments({ tenant_id: "ten_a", title: "Daily briefing pack", executor: "scheduled", execution_mode: null, specialist: "manager", kind: "briefing", status: "todo", lifecycle: "queued", assignee_type: "unassigned", priority: "normal", schedule: { rrule: "FREQ=DAILY;BYHOUR=7", timezone: "Asia/Bahrain" }, next_run_at: t0, source_type: "system", source_actor_id: "sedra", source_label: "Sedra", source_channel: "job" })
    const native = await s.c.resolve("foulad_business_memory").createBusinessAssignments({ tenant_id: "ten_a", title: "AI cash summary", executor: "scheduled", execution_mode: "sedra_ai", specialist: "finance", kind: "report", status: "todo", lifecycle: "queued", assignee_type: "assistant", priority: "normal", schedule: { rrule: "FREQ=DAILY;BYHOUR=7", timezone: "Asia/Bahrain" }, next_run_at: t0, source_type: "person", source_actor_id: "user_1", source_label: null, source_channel: "app" })
    const r = await materializeDue(s.c, { now: new Date(+t0 + MIN) })
    expect(r).toEqual({ created: 1, skipped: 1 })
    const occ = s.db.foulad_business_assignment.filter((x) => x.recurrence_of)
    expect(occ.map((x) => [x.recurrence_of, x.execution_mode])).toEqual([[wf.id, "workflow"]])
    const f = await run("office.feed", manager(s.c), { cursor: "start" })
    expect(f.events.map((e: any) => [e.type, e.source])).toEqual(expect.arrayContaining([["assignment.queued", "scheduled_workflow"], ["alert.occurrence_skipped", "scheduled_workflow"]]))
    expect(native.id).toBeTruthy()
    // The workflow occurrence's lifecycle reports are unaffected by the AI budget.
    expect((await run("office.assignment.report", manager(s.c), { id: occ[0].id, event: "started" })).assignment).toMatchObject({ state: "started", source: "scheduled_workflow" })
  })
})
