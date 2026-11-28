import { model } from "@medusajs/framework/utils"

/** A Sedra subscription invoice. Amounts are exact decimal strings in the currency's precision. */
export const BillingInvoice = model
  .define("foulad_billing_invoice", {
    id: model.id({ prefix: "binv" }).primaryKey(),
    tenant_id: model.text().index(),
    account_id: model.text(),
    number: model.text().unique(),
    period: model.text(),
    status: model.enum(["draft", "open", "paid", "void"]).default("draft"),
    mode: model.enum(["sandbox", "live"]).default("sandbox"),
    currency_code: model.text(),
    lines: model.json(),
    subtotal: model.text(),
    tax: model.text(),
    total: model.text(),
    issued_at: model.dateTime().nullable(),
    due_at: model.dateTime().nullable(),
    paid_at: model.dateTime().nullable(),
    payment_method: model.text().nullable(),
    payment_reference: model.text().nullable(),
    voided_at: model.dateTime().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "period"], unique: true, where: "deleted_at IS NULL AND status <> 'void'" }])
