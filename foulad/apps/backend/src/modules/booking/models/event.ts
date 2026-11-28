import { model } from "@medusajs/framework/utils"

/** Append-only booking history (status transitions, reassignments, notes, payments). */
export const BookingEvent = model.define("foulad_booking_event", {
  id: model.id({ prefix: "bevt" }).primaryKey(),
  tenant_id: model.text().index(),
  booking_id: model.text().index(),
  type: model.text(),
  from_status: model.text().nullable(),
  to_status: model.text().nullable(),
  actor: model.text().nullable(),
  data: model.json().nullable(),
})
