import { model } from "@medusajs/framework/utils"

/** A room, chair, station or piece of equipment at a location. capacity > 1 means shared (that many at once). */
export const BookingResource = model.define("foulad_booking_resource", {
  id: model.id({ prefix: "bres" }).primaryKey(),
  tenant_id: model.text().index(),
  location_id: model.text().index(),
  name: model.text(),
  type: model.text().index(),
  capacity: model.number().default(1),
  status: model.enum(["active", "maintenance", "inactive"]).default("active"),
})
