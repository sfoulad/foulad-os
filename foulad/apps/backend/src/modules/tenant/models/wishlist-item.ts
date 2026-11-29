import { model } from "@medusajs/framework/utils"

/** A product a customer saved, with the business it belongs to (prices and stock are always read live). */
export const WishlistItem = model
  .define("foulad_wishlist_item", {
    id: model.id({ prefix: "wish" }).primaryKey(),
    customer_id: model.text().index(),
    tenant_id: model.text().index(),
    product_id: model.text(),
    variant_id: model.text().nullable(),
  })
  .indexes([{ on: ["customer_id", "tenant_id", "product_id"], unique: true, where: "deleted_at IS NULL" }])
