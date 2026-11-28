import { model } from "@medusajs/framework/utils"

/** A seller inside a marketplace-mode tenant (option b). */
export const Vendor = model
  .define("foulad_vendor", {
    id: model.id({ prefix: "ven" }).primaryKey(),
    tenant_id: model.text().index(),
    handle: model.text(),
    name: model.text(),
    name_ar: model.text().nullable(),
    status: model.enum(["active", "suspended"]).default("active"),
    commission_rate: model.number().default(10), // percent of vendor line subtotal kept by the operator
    contact_email: model.text().nullable(),
    phone: model.text().nullable(),
    commercial_registration: model.text().nullable(),
    metadata: model.json().nullable(),
  })
  .indexes([{ on: ["tenant_id", "handle"], unique: true }])
