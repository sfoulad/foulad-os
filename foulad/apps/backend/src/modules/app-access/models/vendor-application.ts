import { model } from "@medusajs/framework/utils"

/** Waiting-list request to sell on Foulad OS: own store (a) or vendor in a marketplace (b). */
export const VendorApplication = model.define("foulad_vendor_application", {
  id: model.id({ prefix: "vapp" }).primaryKey(),
  applicant_user_id: model.text().index(),
  applicant_email: model.text().nullable(),
  kind: model.enum(["own_store", "marketplace_vendor"]),
  target_tenant_id: model.text().nullable(),
  business_name: model.text(),
  business_name_ar: model.text().nullable(),
  category: model.text().nullable(),
  description: model.text().nullable(),
  phone: model.text().nullable(),
  website: model.text().nullable(),
  instagram: model.text().nullable(),
  commercial_registration: model.text().nullable(),
  status: model.enum(["pending", "approved", "rejected", "withdrawn"]).default("pending"),
  decided_by: model.text().nullable(),
  decided_at: model.dateTime().nullable(),
  decision_note: model.text().nullable(),
  result: model.json().nullable(),
})
