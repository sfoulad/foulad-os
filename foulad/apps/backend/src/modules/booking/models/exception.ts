import { model } from "@medusajs/framework/utils"

/** Absolute (UTC) exceptions: time off, holidays, maintenance (remove availability) or extra availability (adds it). */
export const BookingException = model.define("foulad_booking_exception", {
  id: model.id({ prefix: "bexc" }).primaryKey(),
  tenant_id: model.text().index(),
  owner_type: model.enum(["location", "staff", "resource"]),
  owner_id: model.text().index(),
  kind: model.enum(["time_off", "holiday", "maintenance", "extra_availability"]),
  starts_at: model.dateTime(),
  ends_at: model.dateTime(),
  reason: model.text().nullable(),
})
