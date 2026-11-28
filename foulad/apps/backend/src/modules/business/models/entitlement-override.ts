import { model } from "@medusajs/framework/utils"

/** An audited, optionally expiring platform-administrator override of one entitlement key for one business. */
export const EntitlementOverride = model.define("foulad_entitlement_override", {
  id: model.id({ prefix: "ento" }).primaryKey(),
  tenant_id: model.text().index(),
  key: model.text(),
  value: model.json(),
  reason: model.text(),
  granted_by: model.text(),
  expires_at: model.dateTime().nullable(),
})
