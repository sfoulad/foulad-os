import { catalogVariantKeys, optimiseCatalogImages, type CatalogImageDeps } from "../catalog-images"
import { defaultMediaAllowanceMb, entitlementCatalog, explainEntitlements } from "../entitlement-catalog"

const BASE = "https://media.sedra.one"
const photo = (h: string, n: string) => `${BASE}/media/${h}/products/${n}.jpg`

describe("catalog image keys", () => {
  it("maps a product photo to its three WebP sizes", () => {
    expect(catalogVariantKeys(photo("midad", "pen-1"), BASE)).toEqual({
      key: "media/midad/products/pen-1.jpg", handle: "midad",
      variants: [480, 960, 1600].map((w) => ({ width: w, key: `media/midad/products/pen-1-w${w}.webp` })),
    })
  })
  it("ignores other hosts, other folders and odd names", () => {
    expect(catalogVariantKeys("https://evil.example/media/midad/products/a.jpg", BASE)).toBeNull()
    expect(catalogVariantKeys(`${BASE}/media/midad/uploads/abc.jpg`, BASE)).toBeNull()
    expect(catalogVariantKeys(`${BASE}/media/midad/products/../x.jpg`, BASE)).toBeNull()
    expect(catalogVariantKeys(`${BASE}/media/midad/products/a.webp`, BASE)).toBeNull()
  })
})

describe("optimiseCatalogImages", () => {
  const fake = (existing: string[]) => {
    const puts: string[] = []
    const deps: CatalogImageDeps = {
      listImageUrls: async () => [photo("midad", "a"), photo("midad", "a"), photo("other", "b"), `${BASE}/media/midad/uploads/x-o.png`],
      exists: async (u) => existing.includes(u),
      download: async () => Buffer.from("original"),
      resize: async (_b, w) => Buffer.from(`w${w}`),
      put: async (k) => { puts.push(k) },
    }
    return { deps, puts }
  }
  it("dry run (the default) writes nothing and reports what is missing", async () => {
    const f = fake([`${BASE}/media/midad/products/a-w480.webp`])
    const r = await optimiseCatalogImages(f.deps, { base: BASE })
    expect(f.puts).toEqual([])
    expect(r).toMatchObject({ mode: "dry_run", images: 2, missing_sizes: 5, created: 0, skipped_not_catalog: 1 })
  })
  it("apply writes only the missing sizes, never the original", async () => {
    const f = fake([`${BASE}/media/midad/products/a-w480.webp`])
    const r = await optimiseCatalogImages(f.deps, { base: BASE, apply: true, tenantHandles: ["midad"] })
    expect(f.puts).toEqual(["media/midad/products/a-w960.webp", "media/midad/products/a-w1600.webp"])
    expect(r).toMatchObject({ mode: "apply", images: 1, created: 2, errors: [] })
  })
  it("records failures per image and carries on", async () => {
    const f = fake([])
    f.deps.download = async (u) => { if (u.includes("/other/")) throw new Error("original HTTP 404"); return Buffer.from("x") }
    const r = await optimiseCatalogImages(f.deps, { base: BASE, apply: true })
    expect(r.created).toBe(3)
    expect(r.errors).toEqual(["media/other/products/b.jpg: original HTTP 404"])
  })
})

describe("media allowance in the entitlement catalog", () => {
  it("is listed with its 500 MB default", () => {
    expect(entitlementCatalog().find((d) => d.key === "limits.media_storage_mb")).toMatchObject({ kind: "limit", default_value: 500, unit: "MB", enforcement: "enforced" })
    expect(defaultMediaAllowanceMb()).toBe(500)
  })
  it("explains the default when no plan sets it, and the plan value when one does", () => {
    const ent: any = { modules: {}, features: {}, limits: {}, overrides: [] }
    expect(explainEntitlements(ent, null).find((e) => e.key === "limits.media_storage_mb")?.value).toBe(500)
    expect(explainEntitlements(ent, null).find((e) => e.key === "limits.staff")?.value).toBe(0)
    const withPlan: any = { ...ent, limits: { media_storage_mb: 2000 } }
    expect(explainEntitlements(withPlan, { entitlements: { limits: { media_storage_mb: 2000 } } }).find((e) => e.key === "limits.media_storage_mb")).toMatchObject({ value: 2000, source: "plan" })
  })
})
