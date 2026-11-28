import { model } from "@medusajs/framework/utils"

/**
 * A hostname for a business website. Ownership of custom domains is proven with a DNS TXT record before
 * the domain can be used; hostnames are globally unique (one business only).
 */
export const Domain = model.define("foulad_domain", {
  id: model.id({ prefix: "dom" }).primaryKey(),
  tenant_id: model.text().index(),
  hostname: model.text().unique(),
  kind: model.enum(["sedra_subdomain", "custom"]),
  status: model.enum(["pending_verification", "verified", "provisioning", "active", "failed", "removed"]).default("pending_verification"),
  verification_token: model.text(),
  is_primary: model.boolean().default(false),
  dns_status: model.json().nullable(),
  ssl_status: model.text().nullable(),
  provider_ref: model.text().nullable(),
  last_checked_at: model.dateTime().nullable(),
  verified_at: model.dateTime().nullable(),
})
