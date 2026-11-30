/** Storefront cache version: changes with any stamped input, stable otherwise, null when it cannot be computed. */
import { storefrontCacheVersion, STAMP_COLUMNS } from "../storefront-cache-version"

jest.mock("../scope", () => ({ tenantCategoryIds: async () => ["pcat_1"] }))

const base = () => Object.fromEntries(STAMP_COLUMNS.map((k, i) => [k, k.startsWith("n_") ? String(i + 1) : new Date(1_700_000_000_000 + i * 1000)]))

function container(row: Record<string, any>, opts: { site?: any; fail?: boolean } = {}) {
  const calls: any[] = []
  const c = {
    calls,
    resolve: (key: string) => {
      if (key === "foulad_website") return { listWebsites: async () => (opts.site === null ? [] : [opts.site ?? { published_version: 3, published_at: new Date(1_700_000_000_000), updated_at: new Date(1_700_000_100_000) }]) }
      return { raw: async (sql: string, bindings: any[]) => { calls.push({ sql, bindings }); if (opts.fail) throw new Error("db down"); return { rows: [row] } } }
    },
  }
  return c
}
const tenant = { id: "ten_1", updated_at: new Date(1_700_000_000_000) }

describe("storefront cache version", () => {
  it("is stable for the same state and scoped to the storefront's sales channels", async () => {
    const c1 = container(base()), c2 = container(base())
    const v1 = await storefrontCacheVersion(c1, tenant, ["sc_1"])
    expect(v1).toMatch(/^[0-9a-f]{16}$/)
    expect(await storefrontCacheVersion(c2, tenant, ["sc_1"])).toBe(v1)
    expect(c1.calls[0].bindings).toEqual([["sc_1"], ["pcat_1"]])
  })

  it.each(STAMP_COLUMNS)("changes when %s changes (catalog, price, stock, categories, deletions)", async (k) => {
    const v1 = await storefrontCacheVersion(container(base()), tenant, ["sc_1"])
    const row = base()
    row[k] = row[k] instanceof Date ? new Date((row[k] as Date).getTime() + 1) : String(Number(row[k]) + 1)
    expect(await storefrontCacheVersion(container(row), tenant, ["sc_1"])).not.toBe(v1)
  })

  it("changes with the business settings and the published website", async () => {
    const v1 = await storefrontCacheVersion(container(base()), tenant, ["sc_1"])
    expect(await storefrontCacheVersion(container(base()), { ...tenant, updated_at: new Date(1_700_000_000_001) }, ["sc_1"])).not.toBe(v1)
    expect(await storefrontCacheVersion(container(base(), { site: { published_version: 4, published_at: new Date(1_700_000_000_000), updated_at: new Date(1_700_000_100_000) } }), tenant, ["sc_1"])).not.toBe(v1)
  })

  it("is null when it cannot be computed (the storefront then does not cache HTML)", async () => {
    expect(await storefrontCacheVersion(container(base(), { fail: true }), tenant, ["sc_1"])).toBeNull()
  })
})
