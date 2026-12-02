import { addressUrl, ensureAddress, websiteUrl } from "../website-address"
import { z } from "zod"
import { defineCapability } from "../registry"
import { getSite, publish, themeOf, updateDraft, instructionsFor, draftRevision, diffDraft, discardDraft, createPreviewToken, rollback, THEMES, SiteConfig, Section, SECTION_ANIMATIONS, FEATURE_ICONS, validateDraft } from "../website"
import { AI_SITE_KEYS, ASSISTED_BY, isAiAssisted, type AssistedBy } from "../apple-fm/shapes"
import { professionalDraft } from "../website-templates"
import { manifestOf } from "../themes"
import { cancelSchedule, getSchedule, getTheme, listThemes, schedulePublish, setFavourite } from "../theme-store"
import { FouladError } from "../errors"
import { WEBSITE_MODULE } from "../../../modules/website"

/** Website customization for the app, Agent API and MCP. Publishing is sensitive (human approval for AI). */
/**
 * AI-assisted draft writes (assisted_by on_device or cloud; additive 2026-12-01) are validated in full first
 * (website.validate_draft) and saved as the normalized patch (media ids resolved). Invalid ones are refused with
 * 400 invalid_input, reason draft_validation_failed, and the JSON-pointer issues. Other writes are unchanged.
 */
/**
 * API clients (AI assistants, integrations) are always treated as AI: full validation, recorded as assisted_by
 * "cloud", whatever they declare, so `manual` or `template` cannot skip the checks. People declare it themselves.
 */
export const effectiveAssistedBy = (actor: { type: string }, declared?: AssistedBy | null): AssistedBy | undefined => (actor.type === "api_client" ? "cloud" : declared ?? undefined)

export async function assistedPatch(c: any, tenantId: string, i: { patch: Record<string, unknown>; theme_id?: string; if_revision?: string | null; assisted_by?: AssistedBy | null }, vendorId: string | null = null) {
  if (!isAiAssisted(i.assisted_by)) return i.patch
  const v = await validateDraft(c, tenantId, { patch: i.patch, theme_id: i.theme_id, if_revision: i.if_revision, assisted_by: i.assisted_by }, { vendorId })
  if (!v.valid) throw new FouladError("invalid_input", "The AI draft did not pass validation", { reason: "draft_validation_failed", issues: v.issues })
  return v.normalized_patch as Record<string, unknown>
}
/**
 * Keys of the merchant's own settings (branding, contact, social, navigation, footer): AI-generated content may never
 * change them, but an authorized assistant (MCP with Edit access) may PROPOSE them. The call then creates an approval
 * request; once a manager or owner approves it in the Sedra app, it is applied with the checks a person's edit gets.
 */
export const merchantSettingKeys = (patch: Record<string, unknown>) => Object.keys(patch).filter((k) => !(AI_SITE_KEYS as readonly string[]).includes(k))
export const needsMerchantApproval = (actor: { type: string }, patch: Record<string, unknown>) => actor.type === "api_client" && merchantSettingKeys(patch).length > 0

export const changedBy = (ctx: any) => ({ type: ctx.actor.type === "api_client" ? "ai_assistant" : ctx.actor.type, id: ctx.actor.id, name: ctx.actor.name ?? null, channel: ctx.channel })
defineCapability({
  name: "website.get", title: "Get website configuration", description: "Theme, draft configuration (branding, sections, pages, navigation, SEO) with its draft_revision, and the published version. Send draft_revision back as if_revision when editing.",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true, input: z.object({}).strict(),
  handler: async (ctx) => {
    const s = await ensureAddress(ctx.container, ctx.tenantId!)
    return { theme: themeOf(s.theme_id), draft: s.draft, draft_revision: draftRevision(s.draft), draft_changed_by: s.draft_changed_by ?? null, has_unpublished_changes: JSON.stringify(s.draft) !== JSON.stringify(s.published), published_version: s.published_version, published_at: s.published_at, address: s.address, address_url: s.address ? addressUrl(s.address) : null, url: await websiteUrl(ctx.container, ctx.tenantId!) }
  },
})

defineCapability({
  name: "website.update_draft", title: "Edit the website draft",
  description: "Updates the website DRAFT in one validated step (top-level keys replace: branding, announcement, seo, contact, social, navigation, footer, home, pages; optional theme_id). A complete redesign is one call with several keys. Read website.schema for every section, field and animation. Pass if_revision (from website.get) so a concurrent edit in the Sedra app is never overwritten (409 revision_conflict). Only https links; nothing is published. Supports dry_run.",
  action: "write", scope: "storefront:write", minRole: "manager", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ theme_id: z.string().optional(), patch: z.record(z.string(), z.unknown()), if_revision: z.string().max(32).optional(), assisted_by: z.enum(ASSISTED_BY).optional() }).strict(),
  preview: async (ctx, i) => {
    const s = await getSite(ctx.container, ctx.tenantId!)
    const merged = SiteConfig.safeParse({ ...s.draft, ...i.patch })
    const out: any = { valid: merged.success, errors: merged.success ? null : merged.error.issues.slice(0, 20).map((x) => ({ path: x.path.join("."), message: x.message })), changes_keys: Object.keys(i.patch), revision_matches: !i.if_revision || i.if_revision === draftRevision(s.draft) }
    // Additive (2026-12-01): AI-assisted changes also get the full validation (website.validate_draft).
    const assisted = effectiveAssistedBy(ctx.actor, i.assisted_by)
    // Merchant settings proposed by an assistant are checked as a person's edit (they apply only after approval).
    const proposal = needsMerchantApproval(ctx.actor, i.patch)
    if (proposal) out.requires_approval = { reason: "merchant_settings", keys: merchantSettingKeys(i.patch) }
    if (isAiAssisted(assisted)) out.validation = await validateDraft(ctx.container, ctx.tenantId!, { patch: i.patch, theme_id: i.theme_id, if_revision: i.if_revision, assisted_by: proposal ? "manual" : assisted }, { vendorId: ctx.vendorId })
    return out
  },
  // Merchant settings (branding, contact, social, navigation, footer) from an assistant: approval by a manager or owner.
  apiClientApproval: { reason: "changes to the brand, contact details, social links, navigation or footer", when: (ctx, i) => needsMerchantApproval(ctx.actor, i.patch) },
  handler: async (ctx, i) => {
    const assisted = effectiveAssistedBy(ctx.actor, i.assisted_by)
    // An approved proposal is applied with the checks a person's edit gets (safety, media, schema, references).
    const approvedSettings = !!ctx.approvedExecution && needsMerchantApproval(ctx.actor, i.patch)
    let patch: Record<string, unknown>
    if (approvedSettings) {
      const v = await validateDraft(ctx.container, ctx.tenantId!, { patch: i.patch, theme_id: i.theme_id, if_revision: i.if_revision, assisted_by: "manual" }, { vendorId: ctx.vendorId })
      if (!v.valid) throw new FouladError("invalid_input", "The approved website change did not pass validation", { reason: "draft_validation_failed", issues: v.issues })
      patch = v.normalized_patch as Record<string, unknown>
    } else patch = await assistedPatch(ctx.container, ctx.tenantId!, { ...i, assisted_by: assisted }, ctx.vendorId)
    const r = await updateDraft(ctx.container, ctx.tenantId!, patch, i.theme_id, i.if_revision, { ...changedBy(ctx), ...(assisted ? { assisted_by: assisted } : {}) })
    return { theme_id: r.site.theme_id, warnings: r.warnings, draft_revision: r.revision }
  },
})

defineCapability({
  name: "website.publish", title: "Publish the website",
  description: "Publishes the current draft as a new version visible to customers. AI assistants only create an approval request; a person approves it in the Sedra app.",
  action: "sensitive", scope: "storefront:write", minRole: "manager", tenantScoped: true,
  input: z.object({ note: z.string().max(200).optional() }).strict(),
  preview: async (ctx) => {
    const s = await getSite(ctx.container, ctx.tenantId!)
    return { next_version: (s.published_version ?? 0) + 1, theme_id: s.theme_id }
  },
  handler: async (ctx, i) => {
    const r = await publish(ctx.container, ctx.tenantId!, `${ctx.actor.type}:${ctx.actor.id}`, i.note)
    return { published_version: r.version }
  },
})

defineCapability({
  name: "domains.list", title: "List website domains", description: "The business's hostnames with status and the DNS records needed (verification secrets are never returned).",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true, input: z.object({}).strict(),
  handler: async (ctx) => (await ctx.container.resolve(WEBSITE_MODULE).listDomains({ tenant_id: ctx.tenantId, status: { $ne: "removed" } }, { take: 50 }))
    .map((d: any) => ({ id: d.id, hostname: d.hostname, kind: d.kind, status: d.status, is_primary: d.is_primary, ssl_status: d.ssl_status, last_checked_at: d.last_checked_at, records: instructionsFor(d).records.map((r: any) => ({ type: r.type, name: r.name, purpose: r.purpose })) })),
})

const FONTS = { latin: ["Figtree", "Inter", "DM Sans", "Playfair Display", "Lora", "Cormorant Garamond", "Montserrat", "Instrument Sans", "Fraunces", "Readex Pro"], arabic: ["Tajawal", "IBM Plex Sans Arabic", "Cairo", "Noto Kufi Arabic", "Amiri", "Readex Pro", "Noto Naskh Arabic"] }

defineCapability({
  name: "website.schema",
  title: "Website design schema",
  description: "Everything needed to design a website without guessing: the JSON schema of the website configuration, every section type with its fields, themes with default design tokens and supported sections, fonts, animations (CSS only, respecting reduced motion) and feature icons. Read this before a redesign.",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: false,
  input: z.object({ part: z.enum(["all", "config", "sections", "themes"]).default("all") }).strict(),
  handler: async (_ctx, i) => {
    const js = (x: any) => { const o: any = z.toJSONSchema(x, { target: "draft-2020-12", io: "input" }); delete o.$schema; return o }
    const out: any = {
      format_version: 2,
      notes: ["Localized text is { en, ar }; give both for a bilingual site.", "Images are https URLs, preferably from the media library (media.search, media.import_url).", "Each section accepts optional style { background, align, spacing, width, animation } and anchor.", "branding.motion sets the overall animation level (none, subtle, expressive); visitors who prefer reduced motion never see animations."],
      animations: SECTION_ANIMATIONS, feature_icons: FEATURE_ICONS, fonts: FONTS,
    }
    // Additive per theme (Sedra-Apple Builds 12-15 ignore them): manifest_version, name_ar, tags, limits, variants.
    if (i.part === "all" || i.part === "themes") out.themes = THEMES.map((t) => {
      const m = manifestOf(t.id)
      return m ? { ...t, manifest_version: m.version, name_ar: m.name.ar, description_ar: m.description.ar, tags: m.tags, limits: m.limits, variants: m.variants } : t
    })
    if (i.part === "all" || i.part === "sections") out.sections = js(Section)
    if (i.part === "all" || i.part === "config") out.config = js(SiteConfig)
    return out
  },
})

defineCapability({
  name: "website.preview_link",
  title: "Preview the website draft",
  description: "Creates a private 24-hour link that shows the unpublished draft exactly as customers would see it. Share it with the owner to review before publishing. With theme_id it shows that theme (Theme Store) built from the business's real products and categories, without changing the draft.",
  action: "write", scope: "storefront:read", minRole: "manager", tenantScoped: true,
  input: z.object({ theme_id: z.string().max(40).optional(), theme_version: z.number().int().min(1).optional() }).strict(),
  handler: async (ctx, i) => {
    const t = await createPreviewToken(ctx.container, ctx.tenantId!, { theme_id: i.theme_id, theme_version: i.theme_version })
    const base = (await websiteUrl(ctx.container, ctx.tenantId!)) ?? null
    return { preview_url: base ? `${base.replace(/\/$/, "")}/?preview=${t.preview_token}` : null, expires_at: t.expires_at }
  },
})

defineCapability({
  name: "website.versions.list",
  title: "Website version history",
  description: "Published versions of the website (newest first) with who published them and when.",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true,
  input: z.object({ limit: z.number().int().min(1).max(50).default(20) }).strict(),
  handler: async (ctx, i) => ({ versions: (await ctx.container.resolve(WEBSITE_MODULE).listWebsiteVersions({ tenant_id: ctx.tenantId }, { take: i.limit, order: { version: "DESC" } })).map((v: any) => ({ version: v.version, theme_id: v.theme_id, published_by: v.published_by, note: v.note, published_at: v.created_at })) }),
})

defineCapability({
  name: "website.rollback",
  title: "Restore a previous website version",
  description: "Publishes an earlier version again (as a new version; history is kept). AI assistants only create an approval request.",
  action: "sensitive", scope: "storefront:write", minRole: "manager", tenantScoped: true,
  input: z.object({ version: z.number().int().min(1) }).strict(),
  preview: async (_ctx, i) => ({ will_restore_version: i.version }),
  handler: async (ctx, i) => ({ published_version: (await rollback(ctx.container, ctx.tenantId!, i.version, `${ctx.actor.type}:${ctx.actor.id}`)).version }),
})

defineCapability({
  name: "website.apply_template",
  title: "Start from a professional design",
  description: "Builds a professional website DRAFT for a theme from the business's real data (name, categories, products, delivery options, pickup points, enabled payment methods). Nothing is invented. Use dry_run to see the proposed draft first; then refine it with website.update_draft. Nothing is published.",
  action: "write", scope: "storefront:write", minRole: "manager", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ theme_id: z.string().max(40).optional(), keep_colors: z.boolean().default(false), motion: z.enum(["none", "subtle", "expressive"]).optional(), if_revision: z.string().max(32).optional() }).strict(),
  preview: async (ctx, i) => professionalDraft(ctx.container, ctx.tenantId!, i),
  handler: async (ctx, i) => {
    if (i.theme_id && !themeOf(i.theme_id)) throw new FouladError("invalid_input", "Unknown theme")
    const p = await professionalDraft(ctx.container, ctx.tenantId!, i)
    const r = await updateDraft(ctx.container, ctx.tenantId!, p.draft as any, p.theme_id, i.if_revision, changedBy(ctx))
    return { theme_id: p.theme_id, facts_used: p.facts_used, sections: p.draft.home.sections.map((x: any) => x.type), warnings: r.warnings, draft_revision: r.revision }
  },
})

defineCapability({
  name: "website.diff",
  title: "What changed in the draft",
  description: "Differences between the website draft and the published website: settings changed (branding, navigation, SEO, …), home sections added, removed, changed or reordered, and pages added, removed or changed. Includes who last changed the draft.",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({}).strict(),
  handler: async (ctx) => {
    const s = await getSite(ctx.container, ctx.tenantId!)
    return { ...diffDraft(s.draft, s.published), draft_changed_by: s.draft_changed_by ?? null, draft_revision: draftRevision(s.draft), published_version: s.published_version }
  },
})

defineCapability({
  name: "website.discard_draft",
  title: "Discard draft changes",
  description: "Throws away unpublished draft changes and goes back to the published website. Supports dry_run.",
  action: "write", scope: "storefront:write", minRole: "manager", tenantScoped: true,
  input: z.object({}).strict(),
  preview: async (ctx) => { const s = await getSite(ctx.container, ctx.tenantId!); return diffDraft(s.draft, s.published) },
  handler: async (ctx) => discardDraft(ctx.container, ctx.tenantId!, changedBy(ctx)),
})

/* ------------------------------------------------------------------ Theme Store v1 (D4) */

defineCapability({
  name: "website.themes.list",
  title: "Browse website themes",
  description: "The Theme Store catalogue: every theme with its name (en, ar), layout, modules, colours, fonts, whether it is new, recommended (with reason_code), a favourite of the person, and compatibility with the current draft (unsupported sections, missing modules). Filters: collection, industry, modules (all = every module the theme needs is active; any), favourites. Paged with cursor and limit (at most 50).",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true,
  input: z.object({ collection: z.string().max(40).optional(), industry: z.string().max(40).optional(), modules: z.enum(["all", "any"]).optional(), favourites: z.boolean().optional(), cursor: z.string().max(40).optional(), limit: z.number().int().min(1).max(50).default(20) }).strict(),
  handler: async (ctx, i) => listThemes(ctx.container, ctx.tenantId!, ctx.actor.id, i),
})

defineCapability({
  name: "website.themes.get",
  title: "Get a website theme",
  description: "One Theme Store theme (newest version, or the given version): default design tokens, variants, limits, starter section types, released versions, compatibility with the current draft and whether an update is available for the current theme. To try it, use website.preview_link with theme_id; to use it, website.apply_template with theme_id (a draft; nothing is published).",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true,
  input: z.object({ theme_id: z.string().max(40), version: z.number().int().min(1).optional() }).strict(),
  handler: async (ctx, i) => getTheme(ctx.container, ctx.tenantId!, ctx.actor.id, i.theme_id, i.version),
})

defineCapability({
  name: "website.themes.favourite",
  title: "Mark a theme as a favourite",
  description: "Adds or removes a Theme Store theme from the person's favourites for this business. Idempotent.",
  action: "write", scope: "storefront:read", minRole: "viewer", tenantScoped: true, humanOnly: true,
  input: z.object({ theme_id: z.string().max(40), favourite: z.boolean() }).strict(),
  handler: async (ctx, i) => setFavourite(ctx.container, ctx.tenantId!, ctx.actor.id, i.theme_id, i.favourite),
})

defineCapability({
  name: "website.schedule.get",
  title: "Scheduled website publish",
  description: "The website publish scheduled for later (for example a theme switch at a set time), whether the draft still matches the approved snapshot, and recent schedules with their outcome (published, void because the draft changed, cancelled, failed).",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true,
  input: z.object({}).strict(),
  handler: async (ctx) => getSchedule(ctx.container, ctx.tenantId!),
})

defineCapability({
  name: "website.schedule_publish",
  title: "Schedule the website publish",
  description: "Schedules the current draft, exactly as it is at if_revision, to publish at run_at (5 minutes to 90 days ahead) as a new version. Scheduling is the approval: any later edit to the draft voids it and nothing is published. Rollback works as for any version. AI assistants only create an approval request; a person approves it in the Sedra app.",
  action: "sensitive", scope: "storefront:write", minRole: "manager", tenantScoped: true,
  input: z.object({ run_at: z.string().datetime({ offset: true }), if_revision: z.string().max(32), note: z.string().max(200).optional() }).strict(),
  preview: async (ctx, i) => {
    const s = await getSite(ctx.container, ctx.tenantId!)
    return { run_at: i.run_at, theme_id: s.theme_id, revision_matches: i.if_revision === draftRevision(s.draft), diff: diffDraft(s.draft, s.published) }
  },
  handler: async (ctx, i) => schedulePublish(ctx.container, ctx.tenantId!, `${ctx.actor.type}:${ctx.actor.id}`, i),
})

defineCapability({
  name: "website.schedule.cancel",
  title: "Cancel the scheduled website publish",
  description: "Cancels the scheduled website publish before it runs. Nothing on the live website changes.",
  action: "write", scope: "storefront:write", minRole: "manager", tenantScoped: true,
  input: z.object({}).strict(),
  handler: async (ctx) => cancelSchedule(ctx.container, ctx.tenantId!, `${ctx.actor.type}:${ctx.actor.id}`),
})
