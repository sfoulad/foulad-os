import { model } from "@medusajs/framework/utils"

/**
 * A tenant is one independent business (Foulad Store, Midad Store, ...).
 * Commerce data stays in Medusa's own modules; tenants own it through
 * module links (sales channels, stock locations, products, customers,
 * publishable API keys). See docs/tenant-isolation.md.
 */
export const Tenant = model
  .define("foulad_tenant", {
    id: model.id({ prefix: "ten" }).primaryKey(),
    handle: model.text().unique(),
    name: model.text(),
    status: model.enum(["active", "suspended"]).default("active"),
    // "single" = one merchant brand; "marketplace" = an operator hosting many vendors.
    mode: model.enum(["single", "marketplace"]).default("single"),
    default_currency_code: model.text().default("bhd"),
    default_locale: model.text().default("en"),
    supported_locales: model.json().default({ locales: ["en", "ar"] } as any),
    timezone: model.text().default("Asia/Bahrain"),
    domains: model.json().default({ hosts: [] } as any),
    theme: model.json().nullable(),
    content: model.json().nullable(),
    settings: model.json().nullable(),
    // Descriptive industry (e.g. "beauty_salon"). Never gates features: modules and entitlements do.
    industry: model.text().nullable(),
  })
