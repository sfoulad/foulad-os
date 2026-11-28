import { model } from "@medusajs/framework/utils"

/**
 * A business's Sedra subscription (PLATFORM billing). Completely separate from the business's own
 * commerce payments: nothing here touches customer money, and merchant sales never appear here.
 */
export const BillingAccount = model.define("foulad_billing_account", {
  id: model.id({ prefix: "bacc" }).primaryKey(),
  tenant_id: model.text().unique(),
  plan_code: model.text(),
  cycle: model.enum(["monthly", "yearly"]).default("monthly"),
  currency_code: model.text().default("bhd"),
  status: model.enum(["trialing", "active", "past_due", "suspended", "cancelled", "complimentary"]).default("complimentary"),
  mode: model.enum(["sandbox", "live"]).default("sandbox"),
  billing_email: model.text().nullable(),
  trial_ends_at: model.dateTime().nullable(),
  current_period_start: model.dateTime().nullable(),
  current_period_end: model.dateTime().nullable(),
  note: model.text().nullable(),
  // Lifecycle dates for subscription metrics (null before 2026-11-29).
  activated_at: model.dateTime().nullable(),
  cancelled_at: model.dateTime().nullable(),
})
