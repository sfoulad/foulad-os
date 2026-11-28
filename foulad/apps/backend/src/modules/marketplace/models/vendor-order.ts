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
    // Snapshot at order time so later commission changes never rewrite history (null on rows created before 2026-11-29).
    commission_rate: model.number().nullable(),
    commission_basis: model.text().nullable(), // "vendor_line_subtotal": unit price x quantity, before order discounts, shipping and tax
    commission_recipient: model.text().nullable(), // "sedra" (Sedra Marketplace) or "operator" (merchant-run marketplace)
    // Settlement: pending (order open) -> payable (fulfilled) -> settled (payout confirmed with a reference); reversed if canceled.
    settlement_status: model.text().nullable(),
    settled_at: model.dateTime().nullable(),
    settlement_reference: model.text().nullable(),
  })
  .indexes([{ on: ["order_id", "vendor_id"], unique: true }])
