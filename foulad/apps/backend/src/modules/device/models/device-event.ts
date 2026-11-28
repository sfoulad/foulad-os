import { model } from "@medusajs/framework/utils"

/** Immutable device event log (telemetry, vend lifecycle, maintenance). Nonce prevents replay. */
export const DeviceEvent = model
  .define("foulad_device_event", {
    id: model.id({ prefix: "devt" }).primaryKey(),
    device_id: model.text().index(),
    tenant_id: model.text(),
    type: model.text(),
    nonce: model.text(),
    payload: model.json().nullable(),
    vend_id: model.text().nullable(),
  })
  .indexes([{ on: ["device_id", "nonce"], unique: true }])
