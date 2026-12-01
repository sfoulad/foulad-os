import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { generateSecret } from "../../src/lib/foulad/keys"
import { ALL_SCOPES } from "../../src/lib/foulad/authz"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { decideApproval, invoke as invokeCapability } from "../../src/lib/foulad/pipeline"
import { localDate } from "../../src/lib/foulad/expenses"

jest.setTimeout(240 * 1000)

/**
 * Merchant expenses on real Postgres: BHD precision (3 decimals, exact sums), edit history with revisions, soft delete,
 * summary by category and period, profit before tax in the sales report, AI proposals that run as the approving
 * person, idempotency, permissions and tenant isolation.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME || undefined,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("merchant expenses (finance.expenses.*)", () => {
      let shop: any
      let other: any
      let aiToken: string
      const owner = () => ({ type: "user" as const, id: "user_it_exp_owner", scopes: "*" as const, platformAdmin: false, memberships: { [shop.tenant.id]: "owner" as const } })
      const viewer = () => ({ type: "user" as const, id: "user_it_exp_viewer", scopes: "*" as const, platformAdmin: false, memberships: { [shop.tenant.id]: "viewer" as const } })
      const otherOwner = () => ({ type: "user" as const, id: "user_it_exp_other", scopes: "*" as const, platformAdmin: false, memberships: { [other.tenant.id]: "owner" as const } })
      let n = 0
      const run = (actor: any, capability: string, input: any, opts: { key?: string; dry_run?: boolean; tenant?: string } = {}) =>
        invokeCapability(getContainer(), actor, { capability, tenant: opts.tenant ?? "exp-shop", input, idempotency_key: opts.key ?? `it-exp-${++n}-${Date.now()}`, dry_run: opts.dry_run }, { channel: "app" }) as Promise<any>
      const today = () => localDate(new Date(), "Asia/Bahrain")

      beforeEach(async () => {
        const c = getContainer()
        shop = await provisionTenant(c, { handle: "exp-shop", name: "Expense Shop", currency_code: "bhd" } as any)
        other = await provisionTenant(c, { handle: "exp-other", name: "Other Shop", currency_code: "bhd" } as any)
        const svc: any = c.resolve(TENANT_MODULE)
        const s = generateSecret("fos_ai")
        const client = await svc.createApiClients({ name: "exp-agent", key_prefix: s.prefix, key_hash: s.hash, scopes: { scopes: ALL_SCOPES.filter((x) => x !== "payments:sensitive") } })
        await svc.createTenantMembers({ tenant_id: shop.tenant.id, actor_type: "api_client", actor_id: client.id, role: "manager" })
        aiToken = s.token
      })

      it("records, corrects with history, lists, summarises and soft-deletes with exact BHD amounts", async () => {
        const a = await run(owner(), "finance.expenses.create", { date: today(), amount: 0.105, category: "rent", payment_method: "bank_transfer", supplier: "Landlord", description: "November rent" })
        expect(a.ok).toBe(true)
        expect(a.data.expense).toMatchObject({ amount: "0.105", currency_code: "bhd", category: "rent", revision: 1, is_sedra_revenue: false })
        const b = await run(owner(), "finance.expenses.create", { date: today(), amount: 0.2, category: "utilities", payment_method: "cash" })
        await run(owner(), "finance.expenses.create", { date: today(), amount: 12.345, category: "rent", payment_method: "card" })

        // Precision: a 4th decimal is refused; another currency is refused.
        const bad = await run(owner(), "finance.expenses.create", { date: today(), amount: 1.0005, category: "rent", payment_method: "cash" })
        expect(bad.error).toMatchObject({ code: "invalid_input", details: { reason: "too_many_decimals" } })
        const usd = await run(owner(), "finance.expenses.create", { date: today(), amount: 1, currency_code: "usd", category: "rent", payment_method: "cash" })
        expect(usd.error.details.reason).toBe("currency_mismatch")
        const future = await run(owner(), "finance.expenses.create", { date: "2099-01-01", amount: 1, category: "rent", payment_method: "cash" })
        expect(future.error.details.reason).toBe("expense_date_in_future")

        // Exact sums (0.105 + 0.2 + 12.345 = 12.650, no float drift).
        const list = await run(owner(), "finance.expenses.list", { from_date: today(), to_date: today() })
        expect(list.data.count).toBe(3)
        expect(list.data.totals.by_currency).toEqual([{ currency_code: "bhd", count: 3, total: "12.650" }])
        const rentOnly = await run(owner(), "finance.expenses.list", { category: "rent", limit: 1 })
        expect(rentOnly.data.expenses).toHaveLength(1)
        expect(rentOnly.data.next_cursor).toBeTruthy()
        const page2 = await run(owner(), "finance.expenses.list", { category: "rent", limit: 1, cursor: rentOnly.data.next_cursor })
        expect(page2.data.expenses).toHaveLength(1)
        expect(page2.data.next_cursor).toBeNull()

        // Correction with history and revision check.
        const id = a.data.expense.id
        const upd = await run(owner(), "finance.expenses.update", { id, if_revision: 1, amount: 0.15, reason: "Typo" })
        expect(upd.data.expense).toMatchObject({ amount: "0.150", revision: 2 })
        const stale = await run(owner(), "finance.expenses.update", { id, if_revision: 1, amount: 0.16 })
        expect(stale.error).toMatchObject({ code: "conflict", details: { reason: "revision_conflict", current_revision: 2 } })
        const got = await run(owner(), "finance.expenses.get", { id })
        expect(got.data.history.map((h: any) => h.kind)).toEqual(["created", "updated"])
        expect(got.data.history[1]).toMatchObject({ revision: 2, changes: { amount: { from: "0.105", to: "0.150" } }, reason: "Typo", actor: "user:user_it_exp_owner" })

        // Summary by category and period.
        const sum = await run(owner(), "finance.expenses.summary", { period: "this_month", interval: "day" })
        expect(sum.data.summary.by_currency).toEqual([{ currency_code: "bhd", count: 3, total: "12.695" }])
        expect(sum.data.by_category.map((x: any) => [x.category, x.by_currency[0].total])).toEqual([["rent", "12.495"], ["utilities", "0.200"]])
        expect(sum.data.series).toEqual([{ bucket: today(), by_currency: [{ currency_code: "bhd", count: 3, total: "12.695" }] }])

        // Profit before tax in the sales report (no sales yet: net_before_tax is minus the expenses).
        const sales = await run(owner(), "finance.sales_report", { period: "this_month" })
        expect(sales.data.expenses.by_currency).toEqual([{ currency_code: "bhd", count: 3, expenses_total: "12.695", net_sales: "0.000", net_before_tax: "-12.695" }])
        expect(sales.data.definitions.net_before_tax).toBeTruthy()

        // Soft delete: gone from lists and totals, history kept.
        const del = await run(owner(), "finance.expenses.delete", { id: b.data.expense.id, reason: "Duplicate" })
        expect(del.data.expense.deleted).toMatchObject({ by: "user_it_exp_owner", reason: "Duplicate" })
        const after = await run(owner(), "finance.expenses.list", {})
        expect(after.data.totals.by_currency).toEqual([{ currency_code: "bhd", count: 2, total: "12.495" }])
        const kept = await run(owner(), "finance.expenses.get", { id: b.data.expense.id })
        expect(kept.data.history.map((h: any) => h.kind)).toEqual(["created", "deleted"])
        const again = await run(owner(), "finance.expenses.update", { id: b.data.expense.id, amount: 1 })
        expect(again.error.code).toBe("not_found")
      })

      it("replays the same idempotency key instead of recording twice", async () => {
        const input = { date: today(), amount: 3.5, category: "fees", payment_method: "card" }
        const first = await run(owner(), "finance.expenses.create", input, { key: "it-exp-same-key-1" })
        const second = await run(owner(), "finance.expenses.create", input, { key: "it-exp-same-key-1" })
        expect(second.status).toBe("replayed")
        expect(second.data.expense.id).toBe(first.data.expense.id)
        const list = await run(owner(), "finance.expenses.list", {})
        expect(list.data.count).toBe(1)
        const dry = await run(owner(), "finance.expenses.create", { ...input, amount: 1.25 }, { dry_run: true })
        expect(dry.status).toBe("dry_run")
        expect((await run(owner(), "finance.expenses.list", {})).data.count).toBe(1)
      })

      it("an AI assistant only proposes; the approver records it under their own name", async () => {
        const ai = (cap: string, body: any) => api.post(`/foulad/agent/invoke/${cap}`, body, { headers: { authorization: `Bearer ${aiToken}` }, validateStatus: () => true })
        const p = await ai("finance.expenses.create", { tenant: "exp-shop", idempotency_key: "it-exp-ai-1", input: { date: today(), amount: 7.125, category: "marketing", payment_method: "card" } })
        expect(p.status).toBe(202)
        expect(p.data.status).toBe("pending_approval")
        expect((await run(owner(), "finance.expenses.list", {})).data.count).toBe(0)
        // The assistant can read expenses freely.
        const read = await ai("finance.expenses.list", { tenant: "exp-shop", input: {} })
        expect(read.status).toBe(200)
        const decided: any = await decideApproval(getContainer(), owner(), p.data.approval_id, "approve")
        expect(decided.status).toBe("executed")
        const list = await run(owner(), "finance.expenses.list", {})
        expect(list.data.expenses[0]).toMatchObject({ amount: "7.125", created_by: { id: "user_it_exp_owner" } })
        const got = await run(owner(), "finance.expenses.get", { id: list.data.expenses[0].id })
        expect(got.data.history[0]).toMatchObject({ kind: "created", approval_id: p.data.approval_id })
      })

      it("viewers cannot record or read expenses; other businesses never see them", async () => {
        const mine = await run(owner(), "finance.expenses.create", { date: today(), amount: 2, category: "salaries", payment_method: "bank_transfer" })
        const w = await run(viewer(), "finance.expenses.create", { date: today(), amount: 2, category: "rent", payment_method: "cash" })
        expect(w.error).toMatchObject({ code: "forbidden", details: { reason: "missing_permission", permission: "expenses.record" } })
        const r = await run(viewer(), "finance.expenses.list", {})
        expect(r.error.code).toBe("tenant_forbidden")
        // Viewers still get the sales report, without expense figures.
        const sales = await run(viewer(), "finance.sales_report", { period: "this_month" })
        expect(sales.ok).toBe(true)
        expect(sales.data.expenses).toBeUndefined()
        // Another business: its own id space only (not_found, never "exists elsewhere").
        const x = await run(otherOwner(), "finance.expenses.get", { id: mine.data.expense.id }, { tenant: "exp-other" })
        expect(x.error.code).toBe("not_found")
        const y = await run(otherOwner(), "finance.expenses.delete", { id: mine.data.expense.id }, { tenant: "exp-other" })
        expect(y.error.code).toBe("not_found")
        expect((await run(otherOwner(), "finance.expenses.list", {}, { tenant: "exp-other" })).data.count).toBe(0)
        const z = await run(otherOwner(), "finance.expenses.list", {}, { tenant: "exp-shop" })
        expect(z.error.code).toBe("tenant_forbidden")
      })
    })
  },
})
