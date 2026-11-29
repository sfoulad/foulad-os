import { model } from "@medusajs/framework/utils"

/**
 * Offline (manually recorded) payment ledger of a business: money received outside an online gateway
 * (cash on delivery, cash at pickup, bank transfer, card terminal, cash in store), refunds given back, and
 * reversals of mistaken records. Entries are append-only: a reversal is a new entry that points at the one it
 * reverses; nothing is edited or deleted except the confirmation flag. Merchant money, never Sedra revenue.
 * For orders each payment entry is backed by a real Medusa capture (refunds and reversals by a Medusa refund),
 * so order totals and reports are derived from recorded money.
 */
export const PaymentRecord = model
  .define("foulad_payment_record", {
    id: model.id({ prefix: "payrec" }).primaryKey(),
    tenant_id: model.text().index(),
    target_type: model.enum(["order", "booking"]),
    target_id: model.text().index(),
    kind: model.enum(["payment", "refund", "reversal"]),
    method: model.text(),
    amount: model.bigNumber(),
    currency_code: model.text(),
    received_at: model.dateTime(),
    reference: model.text().nullable(),
    note: model.text().nullable(),
    source: model.text().default("manual"),
    recorded_by: model.text(),
    recorded_by_name: model.text().nullable(),
    reverses_id: model.text().nullable(),
    reversed_by_id: model.text().nullable(),
    confirmed_at: model.dateTime().nullable(),
    confirmed_by: model.text().nullable(),
    medusa_payment_id: model.text().nullable(),
    medusa_capture_id: model.text().nullable(),
    medusa_refund_id: model.text().nullable(),
    attachment_id: model.text().nullable(),
    idempotency_key: model.text().nullable(),
  })
  .indexes([
    { on: ["tenant_id", "idempotency_key"], unique: true, where: "deleted_at IS NULL AND idempotency_key IS NOT NULL" },
    { on: ["tenant_id", "method", "reference"], unique: true, where: "deleted_at IS NULL AND reference IS NOT NULL AND kind = 'payment' AND reversed_by_id IS NULL" },
  ])

/** A receipt or proof of payment (PNG, JPEG or PDF, at most 2 MB) kept privately with the business's records. */
export const PaymentAttachment = model.define("foulad_payment_attachment", {
  id: model.id({ prefix: "payatt" }).primaryKey(),
  tenant_id: model.text().index(),
  content_type: model.text(),
  size: model.number(),
  filename: model.text().nullable(),
  sha256: model.text(),
  data_base64: model.text(),
  uploaded_by: model.text(),
})
