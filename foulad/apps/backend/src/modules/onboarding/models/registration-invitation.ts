import { model } from "@medusajs/framework/utils"

/**
 * Merchant registration invitation (used while registration is invitation-only). Separate from team invitations,
 * which add people to an existing business. Single use, expiring; only a hash of the code is stored.
 */
export const RegistrationInvitation = model.define("foulad_registration_invitation", {
  id: model.id({ prefix: "rinv" }).primaryKey(),
  code_hash: model.text().unique(),
  email: model.text().nullable(),
  phone_e164: model.text().nullable(),
  note: model.text().nullable(),
  status: model.enum(["pending", "used", "revoked", "expired"]).default("pending"),
  expires_at: model.dateTime(),
  created_by: model.text(),
  used_by: model.text().nullable(),
  used_at: model.dateTime().nullable(),
})
