import { model } from "@medusajs/framework/utils"

/**
 * A service provider. Reuses Sedra identity: user_id points at an existing Sedra user (business member).
 * A profile may exist before the person has signed in (user_id null) but never creates a separate login.
 */
export const BookingStaff = model.define("foulad_booking_staff", {
  id: model.id({ prefix: "bstf" }).primaryKey(),
  tenant_id: model.text().index(),
  user_id: model.text().index().nullable(),
  display_name: model.text(),
  title: model.text().nullable(),
  bio: model.text().nullable(),
  specialties: model.json().nullable(),
  location_ids: model.json(),
  bookable: model.boolean().default(true),
  status: model.enum(["active", "inactive"]).default("active"),
})
