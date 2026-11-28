import { model } from "@medusajs/framework/utils"

/** A product or service a participating business asks to sell in a marketplace; moderated by the operator. */
export const MarketplaceListing = model
  .define("foulad_marketplace_listing", {
    id: model.id({ prefix: "mpl" }).primaryKey(),
    participation_id: model.text().index(),
    marketplace_tenant_id: model.text().index(),
    merchant_tenant_id: model.text().index(),
    kind: model.enum(["product", "service"]),
    item_id: model.text().index(),
    status: model.enum(["pending_review", "published", "rejected", "unpublished"]).default("pending_review"),
    note: model.text().nullable(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["participation_id", "kind", "item_id"], unique: true, where: "deleted_at IS NULL" }])
