import { model } from "@medusajs/framework/utils"

/** Invite to a business (or a marketplace vendor seat). Redeemable by matching verified email or by code. */
export const Invitation = model.define("foulad_invitation", {
  id: model.id({ prefix: "inv" }).primaryKey(),
  code_hash: model.text().unique(),
  email: model.text().nullable(),
  tenant_id: model.text().index(),
  vendor_id: model.text().nullable(),
  role: model.enum(["viewer", "operator", "manager", "owner"]),
  status: model.enum(["pending", "accepted", "revoked", "expired"]).default("pending"),
  expires_at: model.dateTime(),
  invited_by: model.text(),
  accepted_by: model.text().nullable(),
  accepted_at: model.dateTime().nullable(),
})
