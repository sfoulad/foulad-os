/** Storefront cache version: changes with any stamped input, stable otherwise, memoised, null when it cannot be computed. */
import { storefrontCacheVersion, withExtras, resetStampMemo, STAMP_COLUMNS, STAMP_SQL, STAMP_TTL_MS } from "../storefront-cache-version"

let catIds = ["pcat_1"]
jest.mock("../scope", () => ({ tenantCategoryIds: async () => catIds }))

const base = () => Object.fromEntries(STAMP_COLUMNS.map((k, i) => [k, k.startsWith("n_") || k.endsWith("_h") ? String(i + 1) : new Date(1_700_000_000_000 + i * 1000)]))

function container(row: Record<string, any>, opts: { site?: any; fail?: boolean; delay?: number } = {}) {
  const calls: any[] = []
  return {
    calls,
    resolve: (key: string) => {
      if (key === "foulad_website") return { listWebsites: async () => (opts.site === null ? [] : [opts.site ?? { published_version: 3, published_at: new Date(1_700_000_000_000), updated_at: new Date(1_700_000_100_000) }]) }
      return { raw: async (sql: string, bindings: any[]) => {
        calls.push({ sql, bindings })
        if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay))
        if (opts.fail) throw new Error("db down")
        return { rows: [row] }
      } }
    },
  }
}
const tenant = { id: "ten_1", updated_at: new Date(1_700_000_000_000) }
let n = 0
// A fresh business id per case keeps cases independent of the memo unless a case tests the memo itself.
const t = () => ({ ...tenant, id: `ten_${++n}` })

beforeEach(() => { resetStampMemo(); catIds = ["pcat_1"] })
afterEach(() => jest.restoreAllMocks())

describe("storefront cache version", () => {
  it("is stable for the same state and scoped to the storefront's sales channels", async () => {
    const c1 = container(base())
    const v1 = await storefrontCacheVersion(c1, tenant, ["sc_1"])
    expect(v1).toMatch(/^[0-9a-f]{16}$/)
    resetStampMemo()
    expect(await storefrontCacheVersion(container(base()), tenant, ["sc_1"])).toBe(v1)
    expect(c1.calls[0].bindings).toEqual([["sc_1"], ["pcat_1"]])
  })

  it.each(STAMP_COLUMNS)("changes when %s changes", async (k) => {
    const v1 = await storefrontCacheVersion(container(base()), tenant, ["sc_1"])
    resetStampMemo()
    const row = base()
    row[k] = row[k] instanceof Date ? new Date((row[k] as Date).getTime() + 1) : String(Number(row[k]) + 1)
    expect(await storefrontCacheVersion(container(row), tenant, ["sc_1"])).not.toBe(v1)
  })

  it("changes with the business record, the published website and the set of categories", async () => {
    const v1 = await storefrontCacheVersion(container(base()), tenant, ["sc_1"])
    expect(await storefrontCacheVersion(container(base()), { ...tenant, updated_at: new Date(1_700_000_000_001) }, ["sc_1"])).not.toBe(v1)
    resetStampMemo()
    expect(await storefrontCacheVersion(container(base(), { site: { published_version: 4, published_at: new Date(1_700_000_000_000), updated_at: new Date(1_700_000_100_000) } }), tenant, ["sc_1"])).not.toBe(v1)
    resetStampMemo()
    catIds = ["pcat_1", "pcat_2"]
    expect(await storefrontCacheVersion(container(base()), tenant, ["sc_1"])).not.toBe(v1)
  })

  it("the public website URL (primary domain) is folded in by the route", () => {
    expect(withExtras("abc", ["https://sedra.one/shop"])).not.toBe(withExtras("abc", ["https://shop.example"]))
    expect(withExtras(null, ["https://x"])).toBeNull()
  })

  it("only published products count, and reservations are not part of the stamp", () => {
    expect(STAMP_SQL).toMatch(/p\.status = 'published'/)
    expect(STAMP_SQL).not.toMatch(/reserved_quantity/)
    expect(STAMP_SQL).toMatch(/stocked_quantity/)
  })

  it("is memoised per business for a few seconds, with one computation for concurrent requests", async () => {
    const c = container(base(), { delay: 20 })
    const b = t()
    const [a1, a2, a3] = await Promise.all([storefrontCacheVersion(c, b, ["sc_1"]), storefrontCacheVersion(c, b, ["sc_1"]), storefrontCacheVersion(c, b, ["sc_1"])])
    expect(c.calls).toHaveLength(1)
    expect(a1).toBe(a2); expect(a2).toBe(a3)
    await storefrontCacheVersion(c, b, ["sc_1"])
    expect(c.calls).toHaveLength(1)
    // A different business or sales-channel set is computed separately.
    await storefrontCacheVersion(c, t(), ["sc_1"])
    await storefrontCacheVersion(c, b, ["sc_2"])
    expect(c.calls).toHaveLength(3)
    // After the memo window it is computed again.
    const now = Date.now()
    jest.spyOn(Date, "now").mockReturnValue(now + STAMP_TTL_MS + 1)
    await storefrontCacheVersion(c, b, ["sc_1"])
    expect(c.calls).toHaveLength(4)
  })

  it("is null when it cannot be computed (the storefront then does not cache HTML)", async () => {
    expect(await storefrontCacheVersion(container(base(), { fail: true }), t(), ["sc_1"])).toBeNull()
  })
})
