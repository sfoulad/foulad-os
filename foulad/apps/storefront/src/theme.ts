/**
 * Storefront side of the layered site resolver (backend: lib/foulad/themes/resolver.ts). The render model is built in
 * this order: the tenant's legacy theme fields, then the theme manifest's render subset (site.theme.manifest), then the
 * merchant's published (or previewed) configuration, then the campaign overlay (site.campaign). Pure; no I/O.
 */

/** Variant slots a manifest may set; each value maps to CSS classes (no per-theme code). */
export const VARIANT_SLOTS = ["header", "hero", "product_card", "product_collection", "category_grid", "features", "announcement"] as const
export type VariantSlot = (typeof VARIANT_SLOTS)[number]
export type Variants = Partial<Record<VariantSlot, string>>

/** The store route's site payload (GET /store/sedra/site). Fields after `config` are optional and additive. */
export type SiteResponse = {
  mode: "preview" | "published" | "unpublished"
  theme?: { id: string; version: number; layout?: string; manifest?: { variants?: Variants; limits?: Record<string, number> } }
  config: any
  campaign?: { id: string; overlay: any; starts_at: string; ends_at: string } | null
} | null

export type RenderModel = {
  /** Design tokens for the page (what Layout used to compute inline). */
  theme: any
  /** Non-classic variants only; empty for every legacy theme. */
  variants: Variants
  /** The live campaign overlay, or null (rendered by the Commerce Calendar deliverable). */
  campaign: NonNullable<NonNullable<SiteResponse>["campaign"]> | null
}

/** Design tokens: the website configuration being shown (published, or the draft in a preview) over the tenant record. */
export function themeTokens(tenant: any, config: any) {
  const b = config?.branding
  return b ? { ...(tenant.theme ?? {}), colors: b.colors, radius: b.radius, font_latin: b.font_latin, font_arabic: b.font_arabic, heading_font: b.heading_font, gradient: b.gradient, button_style: b.button_style, type_scale: b.type_scale, motion: b.motion, header: b.header } : tenant.theme ?? {}
}

export function resolveRender(tenant: any, site: SiteResponse): RenderModel {
  const variants: Variants = {}
  const declared = site?.theme?.manifest?.variants ?? {}
  for (const k of VARIANT_SLOTS) { const v = declared[k]; if (typeof v === "string" && v !== "classic" && /^[a-z0-9_]{1,20}$/.test(v)) variants[k] = v }
  return { theme: themeTokens(tenant, site?.config ?? null), variants, campaign: site?.campaign ?? null }
}

/** Body classes for the variants (`v-<slot>-<value>`); empty string for legacy themes. */
export const variantClasses = (v: Variants) => VARIANT_SLOTS.filter((k) => v[k]).map((k) => ` v-${k.replace(/_/g, "-")}-${v[k]!.replace(/_/g, "-")}`).join("")
