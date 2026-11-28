import { model } from "@medusajs/framework/utils"

/**
 * A physical point of sale (Foulad ATM vending machine, kiosk, POS).
 * Each device is bound to exactly one tenant and one stock location.
 * Hardware safety interlocks live on the device; the platform only
 * records intents and confirmations and can never actuate hardware.
 */
export const Device = model.define("foulad_device", {
  id: model.id({ prefix: "dev" }).primaryKey(),
  tenant_id: model.text().index(),
  code: model.text().unique(),
  name: model.text(),
  kind: model.enum(["vending_machine", "kiosk", "pos"]).default("vending_machine"),
  stock_location_id: model.text(),
  sales_channel_id: model.text(),
  region_id: model.text(),
  key_prefix: model.text().unique(),
  key_hash: model.text(),
  status: model.enum(["active", "maintenance", "disabled"]).default("active"),
  last_seen_at: model.dateTime().nullable(),
  telemetry: model.json().nullable(),
  config: model.json().nullable(),
})
