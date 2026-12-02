jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { getCapability, describeCapability } from "../capabilities"
import { assertExpenseAmount, bucketOfDate, datesInPeriod, isValidDate, withExpenses, expenseView, money, writeResult, EXPENSE_CATEGORY_IDS } from "../expenses"
import { decimalsOf } from "../offline-payments"
import { PERMISSIONS, hasPermission } from "../permissions"
import { approvalPresentation } from "../approval-kinds"
import { ROUTE_COVERAGE } from "../mcp-coverage"

/** Merchant expenses (finance.expenses.*): money precision, period semantics, profit before tax, governance. */

const manager = { type: "user" as const, id: "usr_m", scopes: "*" as const, platformAdmin: false, memberships: { ten_a: "manager" as const } }
const viewer = { ...manager, id: "usr_v", memberships: { ten_a: "viewer" as const } }
const ai = { type: "api_client" as const, id: "apic_1", scopes: ["reports:read", "orders:write"] as any, platformAdmin: false, memberships: { ten_a: "manager" as const } }
const tenant = { id: "ten_a", handle: "shop", settings: {} }

/** Container whose Postgres returns the given per-currency expense totals. */
const containerWith = (rows: any[], calls: any[] = []) => ({ resolve: () => ({ raw: async (sql: string, args: any[]) => { calls.push({ sql, args }); return { rows } } }) })
const report = (byCurrency: any[]) => ({ summary: { by_currency: byCurrency }, definitions: { net_sales: "x" } })
const period = (extra: any = {}) => ({ from: new Date("2026-11-01T00:00:00+03:00"), to: new Date("2026-12-01T00:00:00+03:00"), timezone: "Asia/Bahrain", environment: "production", ...extra })

describe("expense amounts and dates", () => {
  it("keeps BHD at 3 decimals and refuses a 4th", () => {
    expect(assertExpenseAmount(12.345, "bhd")).toBe("12.345")
    expect(assertExpenseAmount(0.001, "bhd")).toBe("0.001")
    expect(assertExpenseAmount(5, "bhd")).toBe("5.000")
    expect(() => assertExpenseAmount(1.2345, "bhd")).toThrow(/At most 3 decimals/)
    try { assertExpenseAmount(1.2345, "bhd") } catch (e: any) { expect(e.toJSON().details.reason).toBe("too_many_decimals"); expect(e.toJSON().user_message.ar).toBeTruthy() }
  })

  it("keeps 2-decimal currencies at 2 decimals", () => {
    expect(assertExpenseAmount(19.99, "usd")).toBe("19.99")
    expect(() => assertExpenseAmount(19.999, "usd")).toThrow(/At most 2 decimals/)
    expect(() => assertExpenseAmount(0, "bhd")).toThrow()
  })

  it("validates calendar dates", () => {
    expect(isValidDate("2026-02-28")).toBe(true)
    expect(isValidDate("2026-02-30")).toBe(false)
    expect(isValidDate("26-2-1")).toBe(false)
  })

  it("an expense counts in a period when the start of its date (business timezone) falls in it", () => {
    // November 2026 in Bahrain (UTC+3): from and to are local midnights.
    expect(datesInPeriod(new Date("2026-10-31T21:00:00Z"), new Date("2026-11-30T21:00:00Z"), "Asia/Bahrain")).toEqual({ first: "2026-11-01", last: "2026-11-30" })
    // A period ending mid-day includes that day (this_month up to now).
    expect(datesInPeriod(new Date("2026-10-31T21:00:00Z"), new Date("2026-11-15T09:00:00Z"), "Asia/Bahrain")).toEqual({ first: "2026-11-01", last: "2026-11-15" })
    // A period starting mid-day starts on the next date.
    expect(datesInPeriod(new Date("2026-11-03T09:00:00Z"), new Date("2026-11-10T09:00:00Z"), "Asia/Bahrain")).toEqual({ first: "2026-11-04", last: "2026-11-10" })
  })

  it("buckets dates like the sales series", () => {
    expect(bucketOfDate("2026-11-18", "day")).toBe("2026-11-18")
    expect(bucketOfDate("2026-11-18", "week")).toBe("2026-11-16")
    expect(bucketOfDate("2026-11-18", "month")).toBe("2026-11")
    expect(bucketOfDate("2026-11-18", "quarter")).toBe("2026-Q4")
  })

  it("views amounts as exact decimal strings from the raw value", () => {
    const v = expenseView({ id: "exp_1", expense_date: "2026-11-02", amount: 0.1, raw_amount: { value: "0.105" }, currency_code: "bhd", category: "rent", payment_method: "cash", revision: 2, created_by: "usr_m" })
    expect(v).toMatchObject({ amount: "0.105", currency_code: "bhd", category_label: { en: "Rent" }, payment_method_label: { en: "Cash" }, revision: 2, deleted: null, is_sedra_revenue: false })
  })
})

describe("profit before tax in the sales report", () => {
  it("adds expenses_total and net_before_tax per currency, exactly, without touching existing fields", async () => {
    const r = report([{ currency_code: "bhd", net_sales: "100.105", total_sales: "110.000" }, { currency_code: "usd", net_sales: "50.00" }])
    const before = JSON.parse(JSON.stringify(r.summary.by_currency))
    await withExpenses(containerWith([{ currency_code: "bhd", total: "40.0025", count: 3 }]) as any, manager as any, tenant, period(), r)
    const [bhd, usd] = r.summary.by_currency as any[]
    expect(bhd).toMatchObject({ ...before[0], expenses_total: "40.003", net_before_tax: "60.103" })
    // USD sales are never reduced by BHD expenses.
    expect(usd).toMatchObject({ ...before[1], expenses_total: "0.00", net_before_tax: "50.00" })
    expect((r as any).expenses.by_currency).toEqual([
      { currency_code: "bhd", count: 3, expenses_total: "40.003", net_sales: "100.105", net_before_tax: "60.103" },
      { currency_code: "usd", count: 0, expenses_total: "0.00", net_sales: "50.00", net_before_tax: "50.00" },
    ])
    expect((r as any).definitions).toMatchObject({ net_sales: "x", net_before_tax: expect.any(String), expenses_total: expect.any(String) })
  })

  it("a currency with expenses but no sales still gets a (negative) net_before_tax in the expenses block", async () => {
    const r: any = report([])
    await withExpenses(containerWith([{ currency_code: "bhd", total: "12.5", count: 1 }]) as any, manager as any, tenant, period(), r)
    expect(r.summary.by_currency).toEqual([])
    expect(r.expenses.by_currency).toEqual([{ currency_code: "bhd", count: 1, expenses_total: "12.500", net_sales: "0.000", net_before_tax: "-12.500" }])
  })

  it("filtered sales (channel, payment status, ...) get no net_before_tax", async () => {
    const r: any = report([{ currency_code: "bhd", net_sales: "10.000" }])
    await withExpenses(containerWith([{ currency_code: "bhd", total: "1", count: 1 }]) as any, manager as any, tenant, period({ channel: "website" }), r)
    expect(r.summary.by_currency[0]).toMatchObject({ expenses_total: "1.000", net_before_tax: null })
    expect(r.expenses).toMatchObject({ net_before_tax_available: false })
  })

  it("passes the business dates and the currency filter to the query; sandbox expenses only for test businesses", async () => {
    const calls: any[] = []
    await withExpenses(containerWith([], calls) as any, manager as any, tenant, period({ currency: "bhd" }), report([]))
    expect(calls[0].args).toEqual(["ten_a", null, "2026-11-01", "2026-11-30", "bhd"])
    const none: any[] = []
    await withExpenses(containerWith([], none) as any, manager as any, tenant, period({ environment: "sandbox" }), report([]))
    expect(none).toEqual([])
    const qa: any[] = []
    await withExpenses(containerWith([], qa) as any, manager as any, { ...tenant, handle: "qa-shop" }, period({ environment: "sandbox" }), report([]))
    expect(qa.length).toBe(1)
  })

  it("a manager vendor seat gets the report unchanged: no expenses, expenses_total or net_before_tax", async () => {
    const vendorManager = { ...manager, id: "usr_vnd", vendorScopes: { ten_a: "vnd_1" } }
    const r: any = report([{ currency_code: "bhd", net_sales: "10.000" }])
    const calls: any[] = []
    await withExpenses(containerWith([{ currency_code: "bhd", total: "1", count: 1 }], calls) as any, vendorManager as any, tenant, period(), r)
    expect(r).toEqual(report([{ currency_code: "bhd", net_sales: "10.000" }]))
    expect(JSON.stringify(r)).not.toMatch(/expenses_total|net_before_tax/)
    expect(calls).toEqual([])
  })

  it("viewers get the report unchanged (expenses include salaries)", async () => {
    const r: any = report([{ currency_code: "bhd", net_sales: "10.000" }])
    const calls: any[] = []
    await withExpenses(containerWith([{ currency_code: "bhd", total: "1", count: 1 }], calls) as any, viewer as any, tenant, period(), r)
    expect(r).toEqual(report([{ currency_code: "bhd", net_sales: "10.000" }]))
    expect(calls).toEqual([])
  })
})

describe("write responses and formatting", () => {
  const full = { expense: { id: "exp_1", revision: 3, amount: "250.500", category: "salaries", supplier: "Payroll" }, deleted: true }

  it("managers get the full expense; a permission-only writer gets { id, revision } and the flags", () => {
    expect(writeResult({ actor: manager, tenantId: "ten_a" }, full)).toEqual(full)
    const operator = { ...viewer, memberships: { ten_a: "operator" as const } }
    expect(writeResult({ actor: operator, tenantId: "ten_a" }, full)).toEqual({ expense: { id: "exp_1", revision: 3 }, deleted: true })
  })

  it("formats with the same decimals table that validates input", () => {
    for (const cur of ["bhd", "kwd", "omr", "jod", "usd", "eur", "jpy", "krw", "sar"]) {
      expect((money("1", cur).split(".")[1] ?? "").length).toBe(decimalsOf(cur))
      const max = Number((1.1).toFixed(decimalsOf(cur)))
      expect(money(assertExpenseAmount(max, cur), cur)).toBe(max.toFixed(decimalsOf(cur)))
    }
    expect(money("0.0005", "bhd")).toBe("0.001")
  })
})

describe("finance.expenses capabilities", () => {
  const names = ["create", "update", "delete", "list", "get", "summary"].map((n) => `finance.expenses.${n}`)

  it("are registered with strict inputs", () => {
    for (const n of names) {
      const c = getCapability(n)!
      expect(c).toBeTruthy()
      expect((describeCapability(c).input_schema as any).additionalProperties).toBe(false)
      expect(c.vendorAware).toBe(true)
    }
  })

  it("writes are proposals for AI and need the expenses.record permission for people", () => {
    for (const n of ["create", "update", "delete"]) {
      const c = getCapability(`finance.expenses.${n}`)!
      expect(c.action).toBe("write")
      expect(c.humanApproval).toBe(true)
      expect(c.permission).toBe("expenses.record")
      expect(describeCapability(c)).toMatchObject({ requires_approval: true, approval_executes_as: "approver", requires_idempotency_key: true, supports_dry_run: true })
    }
    expect(PERMISSIONS["expenses.record"].default_min_role).toBe("manager")
    expect(hasPermission(manager as any, tenant, "expenses.record")).toBe(true)
    expect(hasPermission(viewer as any, tenant, "expenses.record")).toBe(false)
    expect(hasPermission(ai as any, tenant, "expenses.record")).toBe(false)
    expect(hasPermission({ ...viewer, memberships: { ten_a: "operator" } } as any, { ...tenant, settings: { permission_overrides: { "expenses.record": { usr_v: true } } } }, "expenses.record")).toBe(true)
  })

  it("reads need manager role and are readable by AI", () => {
    for (const n of ["list", "get", "summary"]) {
      const c = getCapability(`finance.expenses.${n}`)!
      expect(c).toMatchObject({ action: "read", minRole: "manager" })
      expect(c.humanOnly).toBeFalsy()
    }
  })

  it("validates the fixed category and payment method lists", () => {
    const c = getCapability("finance.expenses.create")!
    expect(EXPENSE_CATEGORY_IDS).toEqual(["inventory_purchase", "rent", "salaries", "utilities", "marketing", "delivery", "fees", "equipment", "other"])
    expect(c.input.safeParse({ date: "2026-11-02", amount: 1.5, category: "rent", payment_method: "cash" }).success).toBe(true)
    expect(c.input.safeParse({ date: "2026-11-02", amount: 1.5, category: "travel", payment_method: "cash" }).success).toBe(false)
    expect(c.input.safeParse({ date: "2026-11-02", amount: 1.5, category: "rent", payment_method: "cheque" }).success).toBe(false)
    expect(c.input.safeParse({ date: "2026-11-02T10:00:00Z", amount: 1.5, category: "rent", payment_method: "cash" }).success).toBe(false)
    expect(c.input.safeParse({ date: "2026-11-02", amount: 1.5, category: "rent", payment_method: "cash", vendor_id: "x" }).success).toBe(false)
  })

  it("approval requests name the expense", () => {
    expect(approvalPresentation({ capability: "finance.expenses.update", tenant_id: "ten_a", input: { id: "exp_1" } })).toMatchObject({ kind: "config_change", target: { type: "expense", id: "exp_1" } })
    expect(approvalPresentation({ capability: "finance.expenses.create", tenant_id: "ten_a", input: { amount: 5 } }).summary.en).toMatch(/^Proposed expense/)
  })

  it("app routes are covered for MCP", () => {
    expect(ROUTE_COVERAGE["POST finance/expenses"]).toEqual({ capability: "finance.expenses.create" })
    expect(ROUTE_COVERAGE["GET finance/expenses/[id]/attachment"]).toHaveProperty("exempt")
  })
})
