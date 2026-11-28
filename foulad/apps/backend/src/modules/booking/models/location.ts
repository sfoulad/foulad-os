import { model } from "@medusajs/framework/utils"

/** A place where services are delivered. Opening hours are BookingRule rows (owner_type "location"). */
export const BookingLocation = model.define("foulad_booking_location", {
  id: model.id({ prefix: "bloc" }).primaryKey(),
  tenant_id: model.text().index(),
  name: model.text(),
  name_ar: model.text().nullable(),
  address: model.json().nullable(),
  timezone: model.text().default("Asia/Bahrain"),
  phone: model.text().nullable(),
  status: model.enum(["active", "inactive"]).default("active"),
  stock_location_id: model.text().nullable(),
})
