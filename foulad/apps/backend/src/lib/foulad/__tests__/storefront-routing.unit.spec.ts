import {
  canonicalPlan, canonicalUrl, hreflangAlternates, isPlatformSubdomain, normalizeHost, platformDomainOf, routeRequest,
  sharedCacheAllowed, slugProblem, storefrontCacheKey, type PlatformDomainLike,
} from "../storefront-routing"
import { addressProblem, RESERVED_ADDRESSES } from "../website-address"
import { BUILTIN_PLATFORM_DOMAINS, mergeRegistry, checkSlugOn, merchantHostnameProblem, listPlatformDomains } from "../platform-domains"
import { WEBSITE_MODULE } from "../../../modules/website"

const SEDRA: PlatformDomainLike = { hostname: "sedra.one", status: "active", is_default: true }
const MADE: PlatformDomainLike = { hostname: "made.bh", status: "testing", reserved_paths: ["souq"], reserved_prefixes: ["made"] }
const OLD: PlatformDomainLike = { hostname: "old.example", status: "retired" }
const REG = [SEDRA, MADE, OLD]

describe("slug rules", () => {
  it("keeps today's sedra.one address messages", () => {
    expect(addressProblem("fouladstore")).toBeNull()
    expect(addressProblem("ab")).toMatch(/3 to 40/)
    expect(addressProblem("a--b")).toBe("Use single hyphens only")
    expect(addressProblem("admin")).toBe("This address is reserved")
    expect(addressProblem("sedrashop")).toBe("This address is reserved")
    expect(addressProblem("qa-shop")).toBe("This address is reserved")
    expect(RESERVED_ADDRESSES.has("account")).toBe(true)
  })
  it("existing production addresses stay valid", () => {
    for (const a of ["fouladstore", "midadstore"]) expect(slugProblem(a)).toBeNull()
  })
  it("refuses uppercase-only shapes, punycode and per-domain reserved words", () => {
    expect(slugProblem("Bad Slug")?.code).toBe("invalid_format")
    expect(slugProblem("xn--mgbh0fb")?.code).toBe("reserved_prefix")
    expect(slugProblem("explore")?.code).toBe("reserved")
    expect(slugProblem("souq")).toBeNull()
    expect(slugProblem("souq", MADE)?.code).toBe("reserved")
    expect(slugProblem("madeinbahrain", MADE)?.code).toBe("reserved_prefix")
    expect(slugProblem("madeinbahrain", SEDRA)).toBeNull()
  })
})

describe("hosts", () => {
  it("normalizes case, port, trailing dot and IDN", () => {
    expect(normalizeHost("Sedra.One.")).toBe("sedra.one")
    expect(normalizeHost("sedra.one:443")).toBe("sedra.one")
    expect(normalizeHost("مثال.example")).toMatch(/^xn--/)
    expect(normalizeHost("evil.com/sedra.one")).toBeNull()
    expect(normalizeHost("user@sedra.one")).toBeNull()
    expect(normalizeHost("localhost")).toBeNull()
  })
  it("matches the apex and every subdomain of every platform domain, never look-alikes", () => {
    expect(platformDomainOf("sedra.one", REG)?.label).toBeNull()
    expect(platformDomainOf("shop.made.bh", REG)?.label).toBe("shop")
    expect(platformDomainOf("a.b.sedra.one", REG)?.label).toBe("a.b")
    expect(platformDomainOf("notsedra.one", REG)).toBeNull()
    expect(platformDomainOf("sedra.one.evil.com", REG)).toBeNull()
    expect(isPlatformSubdomain("fouladstore.sedra.one", REG)).toBe(true)
    expect(isPlatformSubdomain("shop.example.com", REG)).toBe(false)
  })
})

describe("routeRequest", () => {
  it("routes a slug on a platform domain to a storefront with a base path", () => {
    const r = routeRequest({ host: "sedra.one", path: "/fouladstore/products/tea" }, REG)
    expect(r).toMatchObject({ kind: "storefront", slug: "fouladstore", base_path: "/fouladstore", rest: "/products/tea", preview_only: false, redirect_to_lowercase: false })
  })
  it("the same slug on two networks is two different routes", () => {
    const a = routeRequest({ host: "sedra.one", path: "/shop1" }, REG) as any
    const b = routeRequest({ host: "made.bh", path: "/shop1" }, REG) as any
    expect(a.domain.hostname).toBe("sedra.one")
    expect(b.domain.hostname).toBe("made.bh")
    expect(b.preview_only).toBe(true)
  })
  it("never routes reserved paths, the root or non-slug segments to a merchant", () => {
    for (const p of ["/", "/privacy", "/account/orders", "/ar", "/robots.txt", "/sitemap.xml", "/explore"]) expect(routeRequest({ host: "sedra.one", path: p }, REG).kind).toBe("platform_page")
    expect(routeRequest({ host: "made.bh", path: "/souq" }, REG).kind).toBe("platform_page")
  })
  it("flags mixed-case slugs for a redirect", () => {
    expect(routeRequest({ host: "sedra.one", path: "/FouladStore" }, REG)).toMatchObject({ kind: "storefront", slug: "fouladstore", redirect_to_lowercase: true })
  })
  it("subdomains are platform services (www redirects to the apex), never merchants", () => {
    expect(routeRequest({ host: "www.made.bh", path: "/x", search: "?a=1" }, REG)).toEqual({ kind: "redirect", location: "https://made.bh/x?a=1", status: 301 })
    expect(routeRequest({ host: "fouladstore.sedra.one", path: "/" }, REG)).toMatchObject({ kind: "platform_service", label: "fouladstore" })
  })
  it("other hosts are custom domains; retired networks serve nothing", () => {
    expect(routeRequest({ host: "Shop.Example.com", path: "/products" }, REG)).toEqual({ kind: "custom_domain", host: "shop.example.com", path: "/products" })
    expect(routeRequest({ host: "old.example", path: "/shop1" }, REG).kind).toBe("domain_unavailable")
    expect(routeRequest({ host: "bad host", path: "/" }, REG).kind).toBe("invalid_host")
  })
})

describe("caching", () => {
  it("keys always include host, base path, path and locale", () => {
    const k = (host: string, base: string | null, locale = "en") => storefrontCacheKey({ host, basePath: base, path: "/products", locale })
    expect(k("sedra.one", "/shop1")).not.toBe(k("made.bh", "/shop1"))
    expect(k("sedra.one", "/shop1")).not.toBe(k("sedra.one", "/shop2"))
    expect(k("sedra.one", "/shop1")).not.toBe(k("sedra.one", "/shop1", "ar"))
    expect(k("shop.example.com", null)).toBe("sf:v1|shop.example.com|-|/products|en")
    expect(() => k("sedra.one", "/shop1", "fr")).toThrow()
    expect(() => k("", "/shop1")).toThrow()
    expect(() => k("sedra.one", "/../x")).toThrow()
  })
  it("keeps only allow-listed query parameters, in a fixed order", () => {
    const a = storefrontCacheKey({ host: "sedra.one", basePath: "shop1", path: "/products", locale: "en", search: "?utm_source=x&sort=price&page=2" })
    const b = storefrontCacheKey({ host: "sedra.one", basePath: "shop1", path: "/products", locale: "en", search: "?page=2&sort=price" })
    expect(a).toBe(b)
    expect(a).not.toContain("utm")
  })
  it("never shares responses for sessions, carts, previews or writes", () => {
    expect(sharedCacheAllowed({ method: "GET" })).toBe(true)
    expect(sharedCacheAllowed({ method: "POST" })).toBe(false)
    expect(sharedCacheAllowed({ method: "GET", cookie: "fos_cart=abc" })).toBe(false)
    expect(sharedCacheAllowed({ method: "GET", cookie: "other=1; fos_ct=x" })).toBe(false)
    expect(sharedCacheAllowed({ method: "GET", search: "?preview=tok" })).toBe(false)
  })
})

describe("canonical and SEO", () => {
  it("custom primary domain wins; mirrors point to it and stay out of sitemaps; independent memberships are self-canonical", () => {
    const plan = canonicalPlan([
      { kind: "membership", hostname: "sedra.one", slug: "shop1", active: true, is_default_domain: true, content: "mirror" },
      { kind: "membership", hostname: "made.bh", slug: "shop1", active: true, content: "independent" },
      { kind: "custom_domain", hostname: "shop1.com", is_primary: true, active: true },
      { kind: "custom_domain", hostname: "old-shop1.com", is_primary: false, active: false },
    ])
    expect(plan.primary_url).toBe("https://shop1.com")
    expect(plan.entries).toHaveLength(3)
    expect(plan.entries.find((e) => e.url === "https://sedra.one/shop1")).toMatchObject({ canonical_base: "https://shop1.com", in_sitemap: false })
    expect(plan.entries.find((e) => e.url === "https://made.bh/shop1")).toMatchObject({ self_canonical: true, in_sitemap: true })
    expect(canonicalUrl(plan, "https://sedra.one/shop1", "/products/tea")).toBe("https://shop1.com/products/tea")
    expect(canonicalUrl(plan, "https://made.bh/shop1/", "/")).toBe("https://made.bh/shop1")
  })
  it("without a custom domain the default-network membership is primary", () => {
    const plan = canonicalPlan([
      { kind: "membership", hostname: "made.bh", slug: "s", active: true, content: "mirror" },
      { kind: "membership", hostname: "sedra.one", slug: "s", active: true, is_default_domain: true, content: "mirror" },
    ])
    expect(plan.primary_url).toBe("https://sedra.one/s")
  })
  it("hreflang lists supported languages plus x-default", () => {
    const alt = hreflangAlternates("https://sedra.one/shop1/products/tea", ["ar", "en", "fr"], "ar")
    expect(alt.map((a) => a.hreflang)).toEqual(["ar", "en", "x-default"])
    expect(alt[2].href).toBe("https://sedra.one/shop1/products/tea?lang=ar")
  })
})

describe("platform domain registry", () => {
  const container = (rows: any[] | Error) => ({
    resolve: (k: string) => {
      if (k !== WEBSITE_MODULE) throw new Error(k)
      return { listPlatformDomains: async () => { if (rows instanceof Error) throw rows; return rows } }
    },
  })
  it("always contains the built-in default, even when the table is missing", async () => {
    const d = await listPlatformDomains(container(new Error("relation does not exist")))
    expect(d.map((x) => x.hostname)).toEqual(["sedra.one"])
    expect(d[0]).toMatchObject({ is_default: true, status: "active", source: "builtin" })
  })
  it("registry rows add networks and may replace the built-in entry; exactly one default", () => {
    const d = mergeRegistry([
      { id: "pdom_1", hostname: "MADE.BH", status: "testing", is_default: false, name: { en: "Made in Bahrain" }, sort_order: 1 },
      { id: "pdom_2", hostname: "sedra.one", status: "active", is_default: true, name: { en: "Sedra" } },
    ])
    expect(d.map((x) => [x.hostname, x.source, x.is_default])).toEqual([["sedra.one", "registry", true], ["made.bh", "registry", false]])
    expect(BUILTIN_PLATFORM_DOMAINS).toHaveLength(1)
  })
  it("merchants cannot add a platform domain or any of its subdomains", async () => {
    const c = container([{ id: "pdom_1", hostname: "made.bh", status: "planned", name: { en: "Made" } }])
    expect(await merchantHostnameProblem(c, "fouladstore.sedra.one")).toMatchObject({ reason: "platform_subdomain_reserved", platform_domain: "sedra.one" })
    expect(await merchantHostnameProblem(c, "shop.made.bh")).toMatchObject({ reason: "platform_subdomain_reserved", platform_domain: "made.bh" })
    expect(await merchantHostnameProblem(c, "made.bh")).toMatchObject({ reason: "platform_domain" })
    expect(await merchantHostnameProblem(c, "shop.example.com")).toBeNull()
  })
  it("slug check applies per-domain rules and refuses non-platform hosts", async () => {
    const c = container([{ id: "pdom_1", hostname: "made.bh", status: "testing", name: { en: "Made" }, reserved_paths: ["souq"] }])
    expect(await checkSlugOn(c, "made.bh", "souq")).toMatchObject({ valid: false, problem: { code: "reserved" } })
    expect(await checkSlugOn(c, "sedra.one", "souq")).toMatchObject({ valid: true, problem: null })
    expect(await checkSlugOn(c, "shop.example.com", "souq")).toMatchObject({ valid: false, problem: { code: "unknown_platform_domain" } })
  })
})
