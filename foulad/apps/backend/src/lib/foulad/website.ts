import crypto from "crypto"
import { z } from "zod"
import { WEBSITE_MODULE } from "../../modules/website"
import { TENANT_MODULE } from "../../modules/tenant"
import { FouladError } from "./errors"
import { deprovision, edgeConfigured, provisionCustomHostname, provisionSubdomain } from "./edge"
import { activeModules, entitlementsOf } from "./business-modules"

/**
 * Merchant websites: configuration-driven (validated sections, no custom code), rendered by the shared storefront.
 * Draft → preview → publish (immutable version) → rollback. Publishing also updates the legacy tenant theme/content
 * fields so today's storefronts reflect it immediately.
 */
type C = any
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")

/* ------------------------------------------------------------------ schema */

const L = (max: number) => z.object({ en: z.string().max(max).optional(), ar: z.string().max(max).optional() }).strict()
const httpsUrl = z.string().url().max(2000).refine((u) => u.startsWith("https://"), "Only https URLs")
const href = z.string().max(500).refine((h) => /^\/[^\s]*$/.test(h) || /^https:\/\//.test(h) || /^mailto:|^tel:/.test(h), "Use a relative path, https URL, mailto: or tel:")
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const id = z.string().max(60)

export const Section = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), title: L(120), subtitle: L(300).optional(), image_url: httpsUrl.optional(), cta: z.object({ label: L(40), href }).strict().optional() }).strict(),
  z.object({ type: z.literal("announcement"), text: L(200) }).strict(),
  z.object({ type: z.literal("product_collection"), title: L(80).optional(), category_id: id.optional(), product_ids: z.array(id).max(48).optional(), limit: z.number().int().min(1).max(48).default(12) }).strict(),
  z.object({ type: z.literal("service_list"), title: L(80).optional(), service_ids: z.array(id).max(48).optional(), limit: z.number().int().min(1).max(48).default(12) }).strict(),
  z.object({ type: z.literal("booking_cta"), title: L(80), text: L(300).optional(), service_id: id.optional() }).strict(),
  z.object({ type: z.literal("text"), title: L(120).optional(), body: L(5000) }).strict(),
  z.object({ type: z.literal("image_banner"), image_url: httpsUrl, alt: L(200).optional(), href: href.optional() }).strict(),
  z.object({ type: z.literal("locations"), title: L(80).optional() }).strict(),
  z.object({ type: z.literal("contact"), title: L(80).optional() }).strict(),
  z.object({ type: z.literal("faq"), title: L(80).optional(), items: z.array(z.object({ q: L(200), a: L(2000) }).strict()).max(30) }).strict(),
])
export type SectionT = z.infer<typeof Section>

const NavItem = z.object({ label: L(40), href }).strict()
export const SiteConfig = z.object({
  branding: z.object({
    store_name: L(80), logo_url: httpsUrl.nullable().optional(), favicon_url: httpsUrl.nullable().optional(),
    colors: z.object({ primary: hex, accent: hex, background: hex, surface: hex, text: hex, muted: hex }).strict(),
    radius: z.string().regex(/^\d{1,2}px$/).default("8px"), font_latin: z.string().max(40).default("Figtree"), font_arabic: z.string().max(40).default("Tajawal"),
  }).strict(),
  announcement: L(200).nullable().optional(),
  seo: z.object({ title: L(70).optional(), description: L(160).optional(), image_url: httpsUrl.optional() }).strict().default({}),
  contact: z.object({ email: z.string().email().optional(), phone: z.string().max(40).optional(), whatsapp: z.string().max(40).optional(), address: L(300).optional() }).strict().default({}),
  social: z.array(z.object({ network: z.enum(["instagram", "x", "facebook", "tiktok", "snapchat", "youtube", "linkedin", "whatsapp"]), url: httpsUrl }).strict()).max(10).default([]),
  navigation: z.object({ header: z.array(NavItem).max(12).default([]), footer: z.array(NavItem).max(20).default([]) }).strict().default({ header: [], footer: [] }),
  footer: z.object({ text: L(300).optional(), show_locations: z.boolean().default(true) }).strict().default({ show_locations: true }),
  home: z.object({ sections: z.array(Section).max(30) }).strict(),
  pages: z.array(z.object({ slug: z.string().regex(/^[a-z0-9-]{1,60}$/), title: L(80), sections: z.array(Section).max(30), seo: z.object({ title: L(70).optional(), description: L(160).optional() }).strict().optional() }).strict()).max(30).default([]),
}).strict()
export type SiteConfigT = z.infer<typeof SiteConfig>

/* ------------------------------------------------------------------ themes */

export type Theme = { id: string; version: number; name: string; description: string; layout: "grid" | "editorial"; modules: string[]; sections: string[]; defaults: { colors: Record<string, string>; radius: string; font_latin: string; font_arabic: string } }
const ALL = ["hero", "announcement", "product_collection", "service_list", "booking_cta", "text", "image_banner", "locations", "contact", "faq"]
export const THEMES: Theme[] = [
  { id: "retail", version: 1, name: "Retail", description: "Product-first store with collections and banners.", layout: "grid", modules: ["commerce.physical"], sections: ALL.filter((s) => !["service_list", "booking_cta"].includes(s)),
    defaults: { colors: { primary: "#111111", accent: "#C9A227", background: "#FFFFFF", surface: "#F5F5F7", text: "#1D1D1F", muted: "#6E6E73" }, radius: "8px", font_latin: "Figtree", font_arabic: "Tajawal" } },
  { id: "services", version: 1, name: "Services", description: "Appointment-first site: services, team and booking calls to action.", layout: "editorial", modules: ["reservations"], sections: ALL.filter((s) => s !== "product_collection"),
    defaults: { colors: { primary: "#1E3A5F", accent: "#2E86AB", background: "#FFFFFF", surface: "#F4F7FA", text: "#14213D", muted: "#5C6B7A" }, radius: "12px", font_latin: "Figtree", font_arabic: "Tajawal" } },
  { id: "salon", version: 1, name: "Salon and wellness", description: "Soft editorial look for salons, spas and wellness studios.", layout: "editorial", modules: ["reservations"], sections: ALL,
    defaults: { colors: { primary: "#6B4E3D", accent: "#C8A27A", background: "#FBF7F3", surface: "#FFFFFF", text: "#2E2420", muted: "#8A7A70" }, radius: "16px", font_latin: "Figtree", font_arabic: "Tajawal" } },
  { id: "hybrid", version: 1, name: "Hybrid", description: "Products and bookable services together.", layout: "grid", modules: ["commerce.physical", "reservations"], sections: ALL,
    defaults: { colors: { primary: "#000000", accent: "#5E5CE6", background: "#FFFFFF", surface: "#F5F5F7", text: "#1D1D1F", muted: "#6E6E73" }, radius: "10px", font_latin: "Figtree", font_arabic: "Tajawal" } },
]
export const themeOf = (id: string) => THEMES.find((t) => t.id === id)
const SECTION_MODULE: Record<string, string> = { product_collection: "commerce.physical", service_list: "reservations", booking_cta: "reservations" }

function defaultConfig(t: any, theme: Theme): SiteConfigT {
  const name = t.theme?.logo_text ?? { en: t.name }
  const c = t.content ?? {}
  const sections: SectionT[] = [{ type: "hero", title: c.hero_title ?? { en: t.name }, subtitle: c.hero_subtitle } as any]
  if (theme.modules.includes("commerce.physical")) sections.push({ type: "product_collection", limit: 12 } as any)
  if (theme.modules.includes("reservations")) sections.push({ type: "service_list", limit: 12 } as any, { type: "booking_cta", title: { en: "Book an appointment", ar: "احجز موعدًا" } } as any)
  sections.push({ type: "contact" } as any)
  return SiteConfig.parse({
    branding: { store_name: name, colors: { ...theme.defaults.colors, ...(t.theme?.colors ?? {}) }, radius: t.theme?.radius ?? theme.defaults.radius, font_latin: theme.defaults.font_latin, font_arabic: theme.defaults.font_arabic },
    announcement: c.announcement ?? null, seo: c.seo_description ? { description: c.seo_description } : {}, home: { sections },
  })
}

/* ------------------------------------------------------------------ site operations */

export async function getSite(c: C, tenantId: string) {
  const svc = c.resolve(WEBSITE_MODULE)
  const [site] = await svc.listWebsites({ tenant_id: tenantId }, { take: 1 })
  if (site) return site
  const t = await c.resolve(TENANT_MODULE).retrieveTenant(tenantId)
  const mods = await activeModules(c, tenantId)
  const theme = mods.has("commerce.physical") && mods.has("reservations") ? THEMES[3] : mods.has("reservations") ? THEMES[1] : THEMES[0]
  return svc.createWebsites({ tenant_id: tenantId, theme_id: theme.id, theme_version: theme.version, draft: defaultConfig(t, theme) })
}

function checkCompat(theme: Theme, cfg: SiteConfigT, active: Set<string>) {
  const problems: string[] = []
  const all = [...cfg.home.sections, ...cfg.pages.flatMap((p) => p.sections)]
  for (const s of all) {
    if (!theme.sections.includes(s.type)) problems.push(`The ${theme.name} theme does not support "${s.type}" sections`)
    const m = SECTION_MODULE[s.type]
    if (m && !active.has(m)) problems.push(`"${s.type}" needs the ${m} module to be active`)
  }
  const slugs = cfg.pages.map((p) => p.slug)
  if (new Set(slugs).size !== slugs.length) problems.push("Page slugs must be unique")
  return problems
}

/** Replaces the draft (partial top-level keys allowed: { branding }, { home }, { pages } …). Validated; never published. */
export async function updateDraft(c: C, tenantId: string, patch: Record<string, unknown>, themeId?: string) {
  const site = await getSite(c, tenantId)
  const theme = themeOf(themeId ?? site.theme_id)
  if (!theme) throw new FouladError("invalid_input", "Unknown theme")
  const merged = SiteConfig.safeParse({ ...site.draft, ...patch })
  if (!merged.success) throw new FouladError("invalid_input", "Invalid website configuration", z.treeifyError(merged.error))
  const problems = checkCompat(theme, merged.data, await activeModules(c, tenantId))
  const updated = await c.resolve(WEBSITE_MODULE).updateWebsites({ id: site.id, draft: merged.data, ...(themeId ? { theme_id: theme.id, theme_version: theme.version } : {}) })
  return { site: updated, warnings: problems }
}

export async function createPreviewToken(c: C, tenantId: string) {
  const site = await getSite(c, tenantId)
  const token = crypto.randomBytes(24).toString("base64url")
  const expires = new Date(Date.now() + 24 * 3600 * 1000)
  await c.resolve(WEBSITE_MODULE).updateWebsites({ id: site.id, preview_token_hash: sha(token), preview_expires_at: expires })
  return { preview_token: token, expires_at: expires.toISOString(), how_to_use: "GET /store/sedra/site?preview=<token> (with the storefront's publishable key) returns the draft" }
}

function syncLegacy(cfg: SiteConfigT, theme: Theme) {
  const hero = cfg.home.sections.find((s) => s.type === "hero") as any
  return {
    theme: { colors: cfg.branding.colors, radius: cfg.branding.radius, font_latin: cfg.branding.font_latin, font_arabic: cfg.branding.font_arabic, logo_text: cfg.branding.store_name, layout: theme.layout, logo_url: cfg.branding.logo_url ?? null },
    content: { announcement: cfg.announcement ?? null, hero_title: hero?.title ?? null, hero_subtitle: hero?.subtitle ?? null, seo_description: cfg.seo?.description ?? null },
  }
}

/** Publishes the current draft as a new immutable version. Refuses incompatible sections. */
export async function publish(c: C, tenantId: string, actor: string, note?: string, entCheck = true) {
  const site = await getSite(c, tenantId)
  const theme = themeOf(site.theme_id)!
  if (entCheck) {
    const ent = await entitlementsOf(c, tenantId)
    if (ent.features.website_publishing !== true) throw new FouladError("forbidden", "Website publishing is not included in this business's plan", { feature: "website_publishing" })
  }
  const cfg = SiteConfig.parse(site.draft)
  const problems = checkCompat(theme, cfg, await activeModules(c, tenantId))
  if (problems.length) throw new FouladError("conflict", "The draft cannot be published", { problems })
  const svc = c.resolve(WEBSITE_MODULE)
  const version = (site.published_version ?? 0) + 1
  await svc.createWebsiteVersions({ tenant_id: tenantId, version, theme_id: theme.id, theme_version: theme.version, config: cfg, published_by: actor, note: note ?? null })
  const updated = await svc.updateWebsites({ id: site.id, published: cfg, published_version: version, published_at: new Date() })
  const legacy = syncLegacy(cfg, theme)
  const tenants = c.resolve(TENANT_MODULE)
  const t = await tenants.retrieveTenant(tenantId)
  await tenants.updateTenants({ id: tenantId, theme: { ...(t.theme ?? {}), ...legacy.theme }, content: { ...(t.content ?? {}), ...legacy.content } })
  return { site: updated, version }
}

export async function rollback(c: C, tenantId: string, version: number, actor: string) {
  const svc = c.resolve(WEBSITE_MODULE)
  const [v] = await svc.listWebsiteVersions({ tenant_id: tenantId, version }, { take: 1 })
  if (!v) throw new FouladError("not_found", "Version not found")
  const site = await getSite(c, tenantId)
  await svc.updateWebsites({ id: site.id, draft: v.config, theme_id: v.theme_id, theme_version: v.theme_version })
  return publish(c, tenantId, actor, `rollback to version ${version}`)
}

/** Public, customer-safe configuration (published, or draft with a valid preview token). */
export async function publicSite(c: C, tenantId: string, previewToken?: string) {
  const site = await getSite(c, tenantId)
  const theme = themeOf(site.theme_id)!
  if (previewToken) {
    const ok = site.preview_token_hash && site.preview_expires_at && new Date(site.preview_expires_at) > new Date() && crypto.timingSafeEqual(Buffer.from(sha(previewToken)), Buffer.from(site.preview_token_hash))
    if (!ok) throw new FouladError("unauthenticated", "Invalid or expired preview token")
    return { mode: "preview", theme: { id: theme.id, version: theme.version, layout: theme.layout }, config: site.draft }
  }
  if (!site.published) return { mode: "unpublished", theme: { id: theme.id, version: theme.version, layout: theme.layout }, config: null }
  return { mode: "published", version: site.published_version, published_at: site.published_at, theme: { id: theme.id, version: theme.version, layout: theme.layout }, config: site.published }
}

/* ------------------------------------------------------------------ domains */

export const PLATFORM_DOMAIN = "sedra.one"
export const SITES_TARGET = process.env.SEDRA_SITES_TARGET || "sites.sedra.one"
export const RESERVED = new Set(["www", "api", "mcp", "media", "developers", "docs", "admin", "app", "apps", "mail", "smtp", "imap", "status", "sites", "cdn", "static", "assets", "help", "support", "billing", "pay", "payments", "checkout", "auth", "login", "id", "sso", "oauth", "market", "foulad", "midad", "dev", "staging", "test", "preview", "ns1", "ns2", "email", "privacy", "terms", "security", "abuse", "root", "sedra", "store", "shop"])
const HOST = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

const provisioningConfigured = edgeConfigured

/** Connects a verified hostname at the edge (no-op until edge provisioning is configured). */
async function connectEdge(c: C, d: any) {
  const svc = c.resolve(WEBSITE_MODULE)
  if (!edgeConfigured() || !["verified", "provisioning", "active"].includes(d.status)) return d
  const inUse = (await svc.listDomains({ kind: "custom", provider_ref: { $ne: null }, status: { $ne: "removed" } }, { take: 1000, select: ["id"] })).length
  const r = d.kind === "sedra_subdomain" ? await provisionSubdomain(d.hostname) : await provisionCustomHostname(d.hostname, d.provider_ref, inUse)
  const live = r.hostname_status === "active" && r.ssl_status === "active"
  return svc.updateDomains({ id: d.id, provider_ref: r.provider_ref, status: live ? "active" : "provisioning", ssl_status: r.ssl_status })
}

export function instructionsFor(d: any) {
  if (d.kind === "sedra_subdomain") return { records: [], note: "Sedra subdomains need no DNS changes from you." }
  const apex = d.hostname.split(".").length === 2
  return {
    records: [
      { type: "TXT", name: `_sedra-verify.${d.hostname}`, value: `sedra-verify=${d.verification_token}`, purpose: "Proves you control this domain" },
      { type: apex ? "CNAME (flattened / ALIAS)" : "CNAME", name: d.hostname, value: SITES_TARGET, purpose: "Routes visitors to your Sedra website" },
    ],
    note: apex ? "Root domains need a provider that supports CNAME flattening or ALIAS records; otherwise use www." : null,
  }
}

async function dohTxt(name: string): Promise<string[]> {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) })
  const j: any = await r.json()
  return (j.Answer ?? []).map((a: any) => String(a.data).replace(/^"|"$/g, "").replace(/" "/g, ""))
}

export async function addDomain(c: C, tenantId: string, hostnameRaw: string) {
  const hostname = hostnameRaw.trim().toLowerCase().replace(/\.$/, "")
  if (!HOST.test(hostname)) throw new FouladError("invalid_input", "Not a valid hostname")
  const svc = c.resolve(WEBSITE_MODULE)
  let kind: "sedra_subdomain" | "custom" = "custom"
  if (hostname === PLATFORM_DOMAIN || hostname.endsWith(`.${PLATFORM_DOMAIN}`)) {
    const label = hostname.slice(0, -(PLATFORM_DOMAIN.length + 1))
    if (!label || label.includes(".")) throw new FouladError("invalid_input", `Only one-level subdomains of ${PLATFORM_DOMAIN} can be used`)
    if (RESERVED.has(label) || label.length < 3) throw new FouladError("conflict", "This name is reserved")
    kind = "sedra_subdomain"
  } else {
    const ent = await entitlementsOf(c, tenantId)
    if (ent.features.custom_domains !== true) throw new FouladError("forbidden", "Custom domains are not included in this business's plan", { feature: "custom_domains" })
  }
  const [existing] = await svc.listDomains({ hostname }, { take: 1 })
  const token = crypto.randomBytes(16).toString("hex")
  if (existing && existing.status !== "removed") {
    if (existing.tenant_id === tenantId) return existing
    throw new FouladError("conflict", "This hostname is already used by another business")
  }
  const status = kind === "sedra_subdomain" ? "verified" : "pending_verification"
  const row = existing
    ? await svc.updateDomains({ id: existing.id, tenant_id: tenantId, kind, status, verification_token: token, is_primary: false, verified_at: kind === "sedra_subdomain" ? new Date() : null, dns_status: null, ssl_status: null, provider_ref: null })
    : await svc.createDomains({ tenant_id: tenantId, hostname, kind, status, verification_token: token, verified_at: kind === "sedra_subdomain" ? new Date() : null })
  const others = await svc.listDomains({ tenant_id: tenantId, is_primary: true }, { take: 1 })
  if (!others.length && kind === "sedra_subdomain") await svc.updateDomains({ id: row.id, is_primary: true })
  const fresh = (await svc.listDomains({ id: row.id }, { take: 1 }))[0]
  return kind === "sedra_subdomain" ? connectEdge(c, fresh) : fresh
}

/** Checks DNS ownership (custom domains) and reachability. Never marks a domain active without proof. */
export async function checkDomain(c: C, tenantId: string, domainId: string) {
  const svc = c.resolve(WEBSITE_MODULE)
  const [d] = await svc.listDomains({ id: domainId, tenant_id: tenantId }, { take: 1 })
  if (!d || d.status === "removed") throw new FouladError("not_found", "Domain not found")
  const dns: any = { checked_at: new Date().toISOString() }
  let status = d.status
  if (d.kind === "custom" && d.status === "pending_verification") {
    try {
      const txt = await dohTxt(`_sedra-verify.${d.hostname}`)
      dns.txt_found = txt.includes(`sedra-verify=${d.verification_token}`)
      if (dns.txt_found) status = "verified"
    } catch (e: any) {
      dns.error = String(e?.message ?? e).slice(0, 120)
    }
  }
  let ssl: string | null = d.ssl_status
  try {
    const r = await fetch(`https://${d.hostname}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) })
    ssl = "valid"
    dns.https_status = r.status
  } catch (e: any) {
    ssl = "unavailable"
    dns.https_error = String(e?.cause?.code ?? e?.message ?? e).slice(0, 120)
  }
  const provisioning = provisioningConfigured() ? "configured" : "not_configured"
  let updated = await svc.updateDomains({ id: d.id, status, dns_status: { ...dns, provisioning }, ssl_status: ssl, last_checked_at: new Date(), ...(status === "verified" && !d.verified_at ? { verified_at: new Date() } : {}) })
  updated = await connectEdge(c, updated)
  return { domain: updated, instructions: instructionsFor(updated), provisioning, note: provisioning === "not_configured" ? "Ownership is verified, but Sedra cannot serve websites on custom domains yet; the domain will start working once it is enabled." : null }
}

export async function setPrimary(c: C, tenantId: string, domainId: string) {
  const svc = c.resolve(WEBSITE_MODULE)
  const [d] = await svc.listDomains({ id: domainId, tenant_id: tenantId }, { take: 1 })
  if (!d || !["verified", "active"].includes(d.status)) throw new FouladError("conflict", "Only verified domains can be primary")
  const cur = await svc.listDomains({ tenant_id: tenantId, is_primary: true }, { take: 10 })
  if (cur.length) await svc.updateDomains(cur.map((x: any) => ({ id: x.id, is_primary: false })))
  return svc.updateDomains({ id: d.id, is_primary: true })
}

export async function removeDomain(c: C, tenantId: string, domainId: string) {
  const svc = c.resolve(WEBSITE_MODULE)
  const [d] = await svc.listDomains({ id: domainId, tenant_id: tenantId }, { take: 1 })
  if (!d || d.status === "removed") throw new FouladError("not_found", "Domain not found")
  if (edgeConfigured() && d.provider_ref) await deprovision(d.hostname, d.provider_ref)
  return svc.updateDomains({ id: d.id, status: "removed", is_primary: false, provider_ref: null })
}
