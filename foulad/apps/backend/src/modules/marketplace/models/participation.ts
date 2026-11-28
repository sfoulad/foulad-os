import { model } from "@medusajs/framework/utils"

/**
 * An independent business (its own tenant and website) participating in a marketplace tenant.
 * On approval the business gets a vendor record in the marketplace for commission accounting; it stays an
 * independent organization (no vendor seats, no shared customers).
 */
export const MarketplaceParticipation = model
  .define("foulad_marketplace_participation", {
    id: model.id({ prefix: "mpp" }).primaryKey(),
    marketplace_tenant_id: model.text().index(),
    merchant_tenant_id: model.text().index(),
    vendor_id: model.text().nullable(),
    status: model.enum(["pending", "approved", "rejected", "suspended", "withdrawn"]).default("pending"),
    commission_rate: model.number().nullable(),
    note: model.text().nullable(),
    requested_by: model.text(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["marketplace_tenant_id", "merchant_tenant_id"], unique: true, where: "deleted_at IS NULL" }])
