import { model } from "@medusajs/framework/utils"

/**
 * Weekly working/opening hours in the location's local time. Several rows per weekday express breaks
 * (e.g. 09:00-13:00 and 14:00-18:00). owner_type: location | staff | resource.
 */
export const BookingRule = model.define("foulad_booking_rule", {
  id: model.id({ prefix: "brul" }).primaryKey(),
  tenant_id: model.text().index(),
  owner_type: model.enum(["location", "staff", "resource"]),
  owner_id: model.text().index(),
  location_id: model.text().nullable(),
  weekday: model.number(),
  start_time: model.text(),
  end_time: model.text(),
})
