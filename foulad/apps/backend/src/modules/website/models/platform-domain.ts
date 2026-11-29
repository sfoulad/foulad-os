import { model } from "@medusajs/framework/utils"

/**
 * A platform-owned storefront domain (storefront network), managed by Platform Admin. Examples: sedra.one,
 * made.bh. Merchants appear on it under a path (https://<hostname>/<slug>), never under a subdomain: every
 * subdomain of a platform domain is reserved for platform services and official apps.
 *
 * The registry is the single source of truth for which hosts are shared, path-routed origins. Merchant-owned
 * custom domains are NOT here (they live in foulad_domain). See docs/multi-domain-storefronts.md.
 */
export const PlatformDomain = model.define("foulad_platform_domain", {
  id: model.id({ prefix: "pdom" }).primaryKey(),
  /** Apex hostname, lowercase ASCII (punycode for IDN). Globally unique. */
  hostname: model.text().unique(),
  /** planned: registered, nothing served; testing: served to authorized preview only; active: public. */
  status: model.enum(["planned", "testing", "active", "suspended", "retired"]).default("planned"),
  /** The domain used for automatic default addresses (exactly one should be true). */
  is_default: model.boolean().default(false),
  /** Display name per locale: { en, ar }. */
  name: model.json(),
  /** Logo, colors and similar network branding (public). */
  branding: model.json().nullable(),
  /** ISO 3166-1 alpha-2 codes where merchants may join and shoppers are targeted; null = no restriction. */
  countries: model.json().nullable(),
  /** Storefront languages offered on this network, e.g. ["ar", "en"]. */
  languages: model.json().nullable(),
  default_locale: model.text().default("en"),
  default_theme_id: model.text().nullable(),
  /** How a merchant joins: automatic (default address), application (reviewed), invite, closed. */
  membership_mode: model.enum(["automatic", "application", "invite", "closed"]).default("closed"),
  /** Merchant eligibility rules: required plan features, verification level, business types, test policy. */
  eligibility: model.json().nullable(),
  /** Commercial requirements shown to merchants (plan, fee, commission). Informational until billing enforces it. */
  commercial: model.json().nullable(),
  /** Extra first-path segments reserved on this domain only (added to the global reserved list). */
  reserved_paths: model.json().nullable(),
  /** Slug prefixes reserved on this domain only (for example the network's own brand). */
  reserved_prefixes: model.json().nullable(),
  /** SEO defaults: indexable, default Open Graph image, sitemap policy. */
  seo: model.json().nullable(),
  sort_order: model.number().default(0),
  notes: model.text().nullable(),
})
