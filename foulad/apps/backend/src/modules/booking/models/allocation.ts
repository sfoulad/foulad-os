import { model } from "@medusajs/framework/utils"

/**
 * What a booking occupies: one row per staff member or resource unit for [starts_at, ends_at).
 * Written only inside the booking transaction under per-target locks; active=false frees the time.
 */
export const BookingAllocation = model.define("foulad_booking_allocation", {
  id: model.id({ prefix: "balc" }).primaryKey(),
  tenant_id: model.text().index(),
  booking_id: model.text().index(),
  target_type: model.enum(["staff", "resource"]),
  target_id: model.text().index(),
  unit: model.number().default(0),
  starts_at: model.dateTime(),
  ends_at: model.dateTime(),
  active: model.boolean().default(true),
}).indexes([{ on: ["target_id", "starts_at", "ends_at"], where: "active = true AND deleted_at IS NULL" }])
