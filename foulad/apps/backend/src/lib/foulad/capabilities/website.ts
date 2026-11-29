import { addressUrl, ensureAddress, websiteUrl } from "../website-address"
import { z } from "zod"
import { defineCapability } from "../registry"
import { getSite, publish, themeOf, updateDraft, instructionsFor } from "../website"
import { WEBSITE_MODULE } from "../../../modules/website"

/** Website customization for the app, Agent API and MCP. Publishing is sensitive (human approval for AI). */
defineCapability({
  name: "website.get", title: "Get website configuration", description: "Theme, draft configuration (branding, sections, pages, navigation, SEO) and published version.",
  action: "read", scope: "storefront:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true, input: z.object({}).strict(),
  handler: async (ctx) => {
    const s = await ensureAddress(ctx.container, ctx.tenantId!)
    return { theme: themeOf(s.theme_id), draft: s.draft, published_version: s.published_version, published_at: s.published_at, address: s.address, address_url: s.address ? addressUrl(s.address) : null, url: await websiteUrl(ctx.container, ctx.tenantId!) }
  },
})

defineCapability({
  name: "website.update_draft", title: "Edit the website draft",
  description: "Updates the website DRAFT (top-level keys: branding, announcement, seo, contact, social, navigation, footer, home, pages; optional theme_id). Validated; only https links; nothing is published. Supports dry_run.",
  action: "write", scope: "storefront:write", minRole: "manager", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ theme_id: z.string().optional(), patch: z.record(z.string(), z.unknown()) }).strict(),
  handler: async (ctx, i) => {
    const r = await updateDraft(ctx.container, ctx.tenantId!, i.patch, i.theme_id)
    return { theme_id: r.site.theme_id, warnings: r.warnings }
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
