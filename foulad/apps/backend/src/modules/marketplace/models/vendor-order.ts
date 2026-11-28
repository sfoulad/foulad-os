import { model } from "@medusajs/framework/utils"

/**
 * One vendor's share of a customer order. The customer pays once (one Medusa order);
 * this record drives vendor visibility, fulfilment scope and commission/payout.
 */
export const VendorOrder = model
  .define("foulad_vendor_order", {
    id: model.id({ prefix: "vord" }).primaryKey(),
    tenant_id: model.text().index(),
    vendor_id: model.text().index(),
    order_id: model.text().index(),
    item_ids: model.json(),
    currency_code: model.text(),
    subtotal: model.bigNumber(),
    commission: model.bigNumber(),
    payout: model.bigNumber(),
    status: model.enum(["open", "fulfilled", "canceled"]).default("open"),
  })
  .indexes([{ on: ["order_id", "vendor_id"], unique: true }])
