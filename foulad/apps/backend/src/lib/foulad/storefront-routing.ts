/**
 * Multi-domain storefront routing rules (pure functions, no I/O; safe to port to the Workers).
 * See docs/multi-domain-storefronts.md.
 *
 *  - Platform-owned storefront domains (sedra.one, made.bh, ...) are shared origins with PATH-based merchant
 *    URLs: https://<platform-domain>/<slug>/...
 *  - Every subdomain of a platform domain belongs to the platform (services, infrastructure, official apps).
 *    A merchant never gets one.
 *  - Any other host is a merchant-owned custom domain (resolved through foulad_domain), served at the root.
 *  - Cache keys always carry host + base path + path + locale, so two tenants can never share an entry.
 */

export type PlatformDomainStatus = "planned" | "testing" | "active" | "suspended" | "retired"

export type PlatformDomainLike = {
  id?: string | null
  hostname: string
  status: PlatformDomainStatus
  is_default?: boolean | null
  reserved_paths?: string[] | null
  reserved_prefixes?: string[] | null
  languages?: string[] | null
  default_locale?: string | null
}

/** The platform domain that existed before the registry; it is always present even when the table is empty. */
export const BUILTIN_DEFAULT_HOST = "sedra.one"

/**
 * First path segments that belong to the platform on EVERY platform domain (pages, services, well-known files,
 * network pages such as explore and search). A merchant slug can never take one. Adding a word here never breaks
 * an existing address: check existing slugs first (an existing merchant with that slug would stop resolving).
 */
export const GLOBAL_RESERVED_PATHS: ReadonlySet<string> = new Set([
  "ar", "en", "api", "app", "apps", "admin", "administrator", "root", "sedra", "foulad", "www", "web", "site", "sites",
  "store", "stores", "shop", "shops", "market", "marketplace", "mcp", "media", "cdn", "static", "assets", "img", "images",
  "developers", "developer", "docs", "doc", "help", "support", "status", "health", "privacy", "terms", "legal", "security",
  "about", "contact", "pricing", "plans", "blog", "news", "careers", "jobs", "press", "partners", "affiliates",
  "login", "logout", "signin", "signup", "sign-in", "sign-up", "register", "account", "accounts", "auth", "oauth", "sso",
  "checkout", "cart", "orders", "pay", "payment", "payments", "billing", "invoice", "invoices", "wallet",
  "dashboard", "console", "settings", "merchant", "merchants", "business", "businesses", "vendor", "vendors",
  "download", "downloads", "ios", "android", "mail", "email", "webhook", "webhooks", "robots-txt", "sitemap", "favicon",
  "well-known", "test", "qa", "demo", "example", "null", "undefined", "official", "team",
  // Added 2026-11-30 for network pages on platform domains (none was a merchant address at the time).
  "explore", "search", "categories", "category", "collections", "products", "brands", "deals", "offers", "feed", "rss",
  "sitemaps", "network", "networks", "domains", "directory", "apps-store", "app-store", "appstore", "lang", "locale",
])

/** Slug prefixes reserved on every platform domain. "xn--" avoids punycode look-alikes. */
export const GLOBAL_RESERVED_PREFIXES: readonly string[] = ["sedra", "qa-", "xn--"]

/**
 * Subdomain labels Sedra already uses or plans (informational; ALL subdomains of a platform domain are reserved,
 * this list only names them for Platform Admin and documentation).
 */
export const PLATFORM_SERVICE_LABELS: ReadonlySet<string> = new Set([
  "www", "api", "mcp", "media", "developers", "docs", "admin", "app", "apps", "mail", "smtp", "imap", "status", "sites", "cdn",
  "static", "assets", "help", "support", "billing", "pay", "payments", "checkout", "auth", "login", "id", "sso", "oauth",
  "market", "foulad", "midad", "dev", "staging", "test", "preview", "ns1", "ns2", "email", "privacy", "terms", "security",
  "abuse", "root", "sedra", "store", "shop",
])

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/
const HOST_PATTERN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/

export type SlugProblem = { code: "invalid_format" | "double_hyphen" | "reserved" | "reserved_prefix"; message: string }

const lowerList = (xs?: string[] | null) => (xs ?? []).map((x) => String(x).trim().toLowerCase()).filter(Boolean)

/** Why a slug cannot be used on a platform domain (global rules plus that domain's own), or null. Availability is separate. */
export function slugProblem(raw: string, domain?: Pick<PlatformDomainLike, "reserved_paths" | "reserved_prefixes"> | null): SlugProblem | null {
  const s = String(raw ?? "").trim().toLowerCase()
  if (!SLUG_PATTERN.test(s)) return { code: "invalid_format", message: "Use 3 to 40 lowercase letters, digits or hyphens, starting and ending with a letter or digit" }
  if (s.includes("--") && !s.startsWith("xn--")) return { code: "double_hyphen", message: "Use single hyphens only" }
  if (GLOBAL_RESERVED_PATHS.has(s) || lowerList(domain?.reserved_paths).includes(s)) return { code: "reserved", message: "This address is reserved" }
  if ([...GLOBAL_RESERVED_PREFIXES, ...lowerList(domain?.reserved_prefixes)].some((p) => s.startsWith(p))) return { code: "reserved_prefix", message: "This address is reserved" }
  return null
}

/** Whether a first path segment belongs to the platform on this domain (never routed to a merchant). */
export function isReservedPath(segment: string, domain?: Pick<PlatformDomainLike, "reserved_paths"> | null) {
  const s = String(segment ?? "").toLowerCase()
  return GLOBAL_RESERVED_PATHS.has(s) || lowerList(domain?.reserved_paths).includes(s)
}

/** Lowercase ASCII hostname without port or trailing dot (IDN converted to punycode), or null when invalid. */
export function normalizeHost(raw: string): string | null {
  let h = String(raw ?? "").trim().toLowerCase()
  if (!h || h.includes("/") || h.includes("@") || h.includes(" ")) return null
  h = h.replace(/:\d{1,5}$/, "").replace(/\.$/, "")
  if (/[^\x00-\x7f]/.test(h)) {
    try { h = new URL(`http://${h}`).hostname } catch { return null }
  }
  return HOST_PATTERN.test(h) ? h : null
}

/** The platform domain a host is, or is under. `label` is null for the apex, else the subdomain part. */
export function platformDomainOf<D extends PlatformDomainLike>(host: string, domains: D[]): { domain: D; label: string | null } | null {
  const h = normalizeHost(host)
  if (!h) return null
  // Longest match first, so a registered sub-network (if ever added) wins over its parent.
  for (const d of [...domains].sort((a, b) => b.hostname.length - a.hostname.length)) {
    const apex = d.hostname.toLowerCase()
    if (h === apex) return { domain: d, label: null }
    if (h.endsWith(`.${apex}`)) return { domain: d, label: h.slice(0, -(apex.length + 1)) }
  }
  return null
}

/** True when the hostname is a subdomain of any platform domain (reserved for the platform, never a merchant). */
export const isPlatformSubdomain = (host: string, domains: PlatformDomainLike[]) => {
  const m = platformDomainOf(host, domains)
  return !!m && m.label !== null
}

export type RouteDecision<D extends PlatformDomainLike = PlatformDomainLike> =
  | { kind: "invalid_host" }
  | { kind: "domain_unavailable"; domain: D }
  | { kind: "redirect"; location: string; status: 301 }
  | { kind: "platform_page"; domain: D; path: string }
  | { kind: "platform_service"; domain: D; label: string }
  | { kind: "storefront"; domain: D; slug: string; base_path: string; rest: string; preview_only: boolean; redirect_to_lowercase: boolean }
  | { kind: "custom_domain"; host: string; path: string }

/**
 * Host → domain registry → path slug. The caller then resolves the slug to a tenant and storefront membership
 * (or the custom host to a tenant) through the backend; this function never decides a tenant.
 */
export function routeRequest<D extends PlatformDomainLike>(input: { host: string; path: string; search?: string }, domains: D[]): RouteDecision<D> {
  const host = normalizeHost(input.host)
  if (!host) return { kind: "invalid_host" }
  const path = input.path.startsWith("/") ? input.path : `/${input.path}`
  const m = platformDomainOf(host, domains)
  if (!m) return { kind: "custom_domain", host, path }
  const { domain, label } = m
  if (label !== null) {
    if (label === "www") return { kind: "redirect", location: `https://${domain.hostname}${path}${input.search ?? ""}`, status: 301 }
    return { kind: "platform_service", domain, label }
  }
  if (domain.status !== "active" && domain.status !== "testing") return { kind: "domain_unavailable", domain }
  const first = path.split("/")[1] ?? ""
  const lower = first.toLowerCase()
  if (!first || isReservedPath(lower, domain) || !SLUG_PATTERN.test(lower)) return { kind: "platform_page", domain, path }
  return {
    kind: "storefront", domain, slug: lower, base_path: `/${lower}`, rest: path.slice(first.length + 1) || "/",
    preview_only: domain.status === "testing", redirect_to_lowercase: first !== lower,
  }
}

/* ------------------------------------------------------------------ caching */

const CACHEABLE_QUERY = ["page", "sort", "category", "q"]
export const SUPPORTED_LOCALES = ["en", "ar"] as const

/**
 * Shared-cache key for a public storefront response. Host, base path, inner path and locale are mandatory and
 * always present, so the same path on two tenants (or two networks) can never collide. Only allow-listed query
 * parameters are kept, sorted.
 */
export function storefrontCacheKey(i: { host: string; basePath?: string | null; path: string; locale: string; search?: string }) {
  const host = normalizeHost(i.host)
  if (!host) throw new Error("cache key needs a valid host")
  const locale = (SUPPORTED_LOCALES as readonly string[]).includes(i.locale) ? i.locale : null
  if (!locale) throw new Error("cache key needs a supported locale")
  const base = i.basePath ? `/${i.basePath.replace(/^\/+|\/+$/g, "").toLowerCase()}` : ""
  if (base && !SLUG_PATTERN.test(base.slice(1))) throw new Error("cache key base path must be a slug")
  const q = new URLSearchParams(i.search ?? "")
  const kept = CACHEABLE_QUERY.filter((k) => q.has(k)).map((k) => `${k}=${encodeURIComponent(q.get(k)!)}`).join("&")
  return `sf:v1|${host}|${base || "-"}|${i.path.startsWith("/") ? i.path : `/${i.path}`}|${locale}${kept ? `|${kept}` : ""}`
}

/**
 * Whether a request may be answered from (or stored in) a shared cache: anonymous GET/HEAD only, no Sedra
 * session, cart, preview or customer cookie, no preview parameter.
 */
export function sharedCacheAllowed(i: { method: string; cookie?: string | null; search?: string }) {
  if (i.method !== "GET" && i.method !== "HEAD") return false
  if (/(?:^|;\s*)(?:fos_|__Secure-sedra|__Host-sedra|sedra_)/i.test(i.cookie ?? "")) return false
  if (new URLSearchParams(i.search ?? "").has("preview")) return false
  return true
}

/* ------------------------------------------------------------------ canonical and SEO */

export type Presence =
  | { kind: "custom_domain"; hostname: string; is_primary: boolean; active: boolean }
  | { kind: "membership"; hostname: string; slug: string; active: boolean; is_primary?: boolean; is_default_domain?: boolean; content: "mirror" | "independent" }

export const presenceUrl = (p: Presence) => (p.kind === "custom_domain" ? `https://${p.hostname}` : `https://${p.hostname}/${p.slug}`)

/**
 * One business, several public presences (custom domain, sedra.one/<slug>, made.bh/<slug>...). Exactly one is
 * primary. Mirrors (same content) declare the primary as canonical and stay out of sitemaps; independent
 * memberships (their own language, country or assortment) are self-canonical and listed in their network's sitemap.
 * Primary: active primary custom domain, else the membership marked primary, else the membership on the default
 * platform domain, else the first active membership.
 */
export function canonicalPlan(presences: Presence[]) {
  const live = presences.filter((p) => p.active)
  const primary =
    live.find((p) => p.kind === "custom_domain" && p.is_primary) ??
    live.find((p) => p.kind === "membership" && p.is_primary) ??
    live.find((p) => p.kind === "membership" && p.is_default_domain) ??
    live.find((p) => p.kind === "membership") ??
    null
  const primaryUrl = primary ? presenceUrl(primary) : null
  const entries = live.map((p) => {
    const url = presenceUrl(p)
    const self = p === primary || (p.kind === "membership" && p.content === "independent")
    return { url, canonical_base: self ? url : primaryUrl!, self_canonical: self, in_sitemap: self }
  })
  return { primary_url: primaryUrl, entries }
}

/** Canonical URL of a page served at `servedBase + innerPath`. */
export function canonicalUrl(plan: ReturnType<typeof canonicalPlan>, servedBase: string, innerPath: string) {
  const e = plan.entries.find((x) => x.url === servedBase.replace(/\/$/, ""))
  const base = e?.canonical_base ?? plan.primary_url ?? servedBase
  const p = innerPath === "/" ? "" : innerPath.startsWith("/") ? innerPath : `/${innerPath}`
  return `${base.replace(/\/$/, "")}${p}`
}

/** hreflang alternates for one page (today's storefront selects the language with ?lang=). */
export function hreflangAlternates(pageUrl: string, languages: string[], defaultLocale: string) {
  const u = (l: string) => {
    const x = new URL(pageUrl)
    x.searchParams.set("lang", l)
    return x.toString()
  }
  const langs = languages.filter((l) => (SUPPORTED_LOCALES as readonly string[]).includes(l))
  return [...langs.map((l) => ({ hreflang: l, href: u(l) })), { hreflang: "x-default", href: u(langs.includes(defaultLocale) ? defaultLocale : langs[0] ?? "en") }]
}
