import { model } from "@medusajs/framework/utils"

export const VendTransaction = model.define("foulad_vend_transaction", {
  id: model.id({ prefix: "vend" }).primaryKey(),
  device_id: model.text().index(),
  tenant_id: model.text(),
  cart_id: model.text().nullable(),
  order_id: model.text().nullable(),
  status: model
    .enum(["created", "paid", "dispensed", "dispense_failed", "refund_requested", "refunded", "cancelled"])
    .default("created"),
  items: model.json(),
  amount: model.bigNumber().nullable(),
  currency_code: model.text(),
  payment_reference: model.text().nullable(),
  failure_reason: model.text().nullable(),
})
