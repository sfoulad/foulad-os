import { model } from "@medusajs/framework/utils"

export const VERIFICATION_STATUSES = [
  "not_started", "in_progress", "submitted", "under_review", "info_required", "verified", "rejected", "expiring_soon", "expired", "suspended", "revoked",
] as const

/**
 * Business verification (separate from account creation and phone verification): one row per business.
 * Registry data is a dated snapshot with its source; it never proves authority by itself.
 */
export const BusinessVerification = model.define("foulad_business_verification", {
  id: model.id({ prefix: "bver" }).primaryKey(),
  tenant_id: model.text().unique(),
  status: model.enum([...VERIFICATION_STATUSES]).default("not_started"),
  country_code: model.text().default("bh"),
  licence_type: model.text().nullable(),
  registration_number: model.text().nullable(),
  branch_number: model.text().nullable(),
  legal_name_en: model.text().nullable(),
  legal_name_ar: model.text().nullable(),
  legal_entity_type: model.text().nullable(),
  registry: model.json().nullable(),
  registry_source: model.text().nullable(),
  registry_checked_at: model.dateTime().nullable(),
  authority: model.json().nullable(),
  checks: model.json().nullable(),
  licence_expires_at: model.dateTime().nullable(),
  grace_until: model.dateTime().nullable(),
  submitted_at: model.dateTime().nullable(),
  submitted_by: model.text().nullable(),
  verified_at: model.dateTime().nullable(),
  last_verified_at: model.dateTime().nullable(),
  decided_by: model.text().nullable(),
  decided_at: model.dateTime().nullable(),
  decision_reason: model.text().nullable(),
  info_request: model.json().nullable(),
  expiry_notified: model.json().nullable(),
})
