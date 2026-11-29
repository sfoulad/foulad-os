import { model } from "@medusajs/framework/utils"

/** Verification history: every status change and review decision, with who, when, why and the evidence used. */
export const VerificationEvent = model.define("foulad_verification_event", {
  id: model.id({ prefix: "vev" }).primaryKey(),
  verification_id: model.text().index(),
  tenant_id: model.text().index(),
  kind: model.text(),
  from_status: model.text().nullable(),
  to_status: model.text().nullable(),
  actor_type: model.enum(["user", "platform_admin", "system"]),
  actor_id: model.text().nullable(),
  reason: model.text().nullable(),
  evidence: model.json().nullable(),
})
