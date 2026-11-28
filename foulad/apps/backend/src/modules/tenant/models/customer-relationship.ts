import { model } from "@medusajs/framework/utils"

/**
 * Merchant-specific data about one platform customer (the Medusa customer stays the single identity).
 * Membership itself is the tenant-customer link; this row holds what only that business may see: notes,
 * consent and communication preferences. Created when a business first records such data.
 */
export const CustomerRelationship = model
  .define("foulad_customer_relationship", {
    id: model.id({ prefix: "crel" }).primaryKey(),
    tenant_id: model.text().index(),
    customer_id: model.text().index(),
    status: model.enum(["active", "blocked", "erased"]).default("active"),
    notes: model.text().nullable(),
    marketing_consent: model.boolean().default(false),
    consent_updated_at: model.dateTime().nullable(),
    consent_source: model.text().nullable(),
    communication_preferences: model.json().nullable(),
    loyalty: model.json().nullable(),
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "customer_id"], unique: true, where: "deleted_at IS NULL" }])
