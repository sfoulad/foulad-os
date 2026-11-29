import { WEBSITE_MODULE } from "../../modules/website"
import {
  BUILTIN_DEFAULT_HOST, GLOBAL_RESERVED_PATHS, GLOBAL_RESERVED_PREFIXES, PLATFORM_SERVICE_LABELS,
  platformDomainOf, slugProblem, type PlatformDomainLike, type PlatformDomainStatus,
} from "./storefront-routing"

/**
 * Platform domain registry (Platform Admin): the storefront networks Sedra operates, such as sedra.one and
 * made.bh. Rows live in foulad_platform_domain; the original default domain is always present even before the
 * table has rows (or before its migration ran), so nothing that works today depends on seeding.
 */
type C = any

export type PlatformDomain = PlatformDomainLike & {
  id: string | null
  name: { en: string; ar?: string }
  branding: Record<string, unknown> | null
  countries: string[] | null
  languages: string[] | null
  default_locale: string
  default_theme_id: string | null
  membership_mode: "automatic" | "application" | "invite" | "closed"
  eligibility: Record<string, unknown> | null
  commercial: Record<string, unknown> | null
  seo: Record<string, unknown> | null
  sort_order: number
  source: "registry" | "builtin"
}

/** The registry entry that exists implicitly: today's sedra.one behaviour, described as data. */
export const BUILTIN_PLATFORM_DOMAINS: PlatformDomain[] = [{
  id: null, hostname: BUILTIN_DEFAULT_HOST, status: "active", is_default: true,
  name: { en: "Sedra", ar: "سدرة" }, branding: null, countries: null, languages: ["en", "ar"], default_locale: "en",
  default_theme_id: null, membership_mode: "automatic",
  eligibility: { test_businesses_public: false, requires_active_business: true },
  commercial: null, reserved_paths: [], reserved_prefixes: [], seo: { indexable: true }, sort_order: 0, source: "builtin",
}]

const STATUSES: PlatformDomainStatus[] = ["planned", "testing", "active", "suspended", "retired"]

function fromRow(r: any): PlatformDomain {
  return {
    id: r.id, hostname: String(r.hostname).toLowerCase(), status: STATUSES.includes(r.status) ? r.status : "planned", is_default: !!r.is_default,
    name: r.name ?? { en: r.hostname }, branding: r.branding ?? null, countries: r.countries ?? null, languages: r.languages ?? null,
    default_locale: r.default_locale ?? "en", default_theme_id: r.default_theme_id ?? null, membership_mode: r.membership_mode ?? "closed",
    eligibility: r.eligibility ?? null, commercial: r.commercial ?? null, reserved_paths: r.reserved_paths ?? [], reserved_prefixes: r.reserved_prefixes ?? [],
    seo: r.seo ?? null, sort_order: Number(r.sort_order ?? 0), source: "registry",
  }
}

/** Merges the built-in entry with registry rows (a row with the same hostname replaces the built-in entry). */
export function mergeRegistry(rows: any[]): PlatformDomain[] {
  const byHost = new Map<string, PlatformDomain>(BUILTIN_PLATFORM_DOMAINS.map((d) => [d.hostname, d]))
  for (const r of rows) byHost.set(String(r.hostname).toLowerCase(), fromRow(r))
  const all = [...byHost.values()]
  // Exactly one default: the first registry row marked default, else the built-in one.
  const def = all.find((d) => d.source === "registry" && d.is_default) ?? all.find((d) => d.is_default) ?? all[0]
  return all.map((d) => ({ ...d, is_default: d === def })).sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.sort_order - b.sort_order || a.hostname.localeCompare(b.hostname))
}

/** Every platform domain (all statuses). Never throws: a missing table falls back to the built-in entry. */
export async function listPlatformDomains(c: C): Promise<PlatformDomain[]> {
  let rows: any[] = []
  try {
    rows = await c.resolve(WEBSITE_MODULE).listPlatformDomains({}, { take: 500 })
  } catch {
    rows = []
  }
  return mergeRegistry(rows)
}

/** The platform domain used for automatic default addresses. */
export async function defaultPlatformDomain(c: C) {
  return (await listPlatformDomains(c)).find((d) => d.is_default)!
}

/** Platform Admin view of the registry plus the global rules every domain inherits. */
export async function registryView(c: C) {
  const domains = await listPlatformDomains(c)
  return {
    domains,
    default_hostname: domains.find((d) => d.is_default)?.hostname ?? BUILTIN_DEFAULT_HOST,
    rules: {
      merchant_urls: "path",
      merchant_subdomains: false,
      global_reserved_paths: [...GLOBAL_RESERVED_PATHS].sort(),
      global_reserved_prefixes: [...GLOBAL_RESERVED_PREFIXES],
      service_subdomains: [...PLATFORM_SERVICE_LABELS].sort(),
      slug_pattern: "3-40 characters: a-z, 0-9 and single hyphens, starting and ending with a letter or digit",
    },
  }
}

/** Validation-only slug check for one platform domain (availability across memberships is a later slice). */
export async function checkSlugOn(c: C, hostname: string, slug: string) {
  const domains = await listPlatformDomains(c)
  const m = platformDomainOf(hostname, domains)
  if (!m || m.label !== null) return { hostname: hostname.toLowerCase(), slug: slug.toLowerCase(), valid: false, problem: { code: "unknown_platform_domain", message: "Not a platform domain" } }
  const problem = slugProblem(slug, m.domain)
  return { hostname: m.domain.hostname, slug: String(slug).trim().toLowerCase(), valid: !problem, problem }
}

/** When `hostname` is a platform domain or one of its subdomains, why a merchant cannot add it; else null. */
export async function merchantHostnameProblem(c: C, hostname: string) {
  const m = platformDomainOf(hostname, await listPlatformDomains(c))
  if (!m) return null
  if (m.label === null) return { reason: "platform_domain", platform_domain: m.domain.hostname, message: `${m.domain.hostname} is a Sedra platform domain and cannot be added as a website domain` }
  return { reason: "platform_subdomain_reserved", platform_domain: m.domain.hostname, message: `Subdomains of ${m.domain.hostname} are reserved for Sedra services. Websites on ${m.domain.hostname} use a path address (https://${m.domain.hostname}/<address>); to use a hostname of your own, add a domain you own.` }
}
