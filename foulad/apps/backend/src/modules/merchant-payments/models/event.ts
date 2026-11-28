import { model } from "@medusajs/framework/utils"

/** Change history of a merchant payment account (never contains secret values). */
export const MerchantPaymentEvent = model.define("foulad_merchant_payment_event", {
  id: model.id({ prefix: "mpev" }).primaryKey(),
  tenant_id: model.text().index(),
  account_id: model.text().index(),
  kind: model.text(),
  actor: model.text().nullable(),
  detail: model.json().nullable(),
})
