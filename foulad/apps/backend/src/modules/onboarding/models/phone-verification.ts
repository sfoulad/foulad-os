import { model } from "@medusajs/framework/utils"

/**
 * A mobile number verified for a Sedra merchant account (owner, manager, employee). History is kept: changing the
 * number marks the previous row "replaced". At most one ACTIVE row per number across all accounts (no shared
 * numbers, no silent takeover). The verification provider (Firebase today) is replaceable; Sedra is authoritative.
 */
export const PhoneVerification = model
  .define("foulad_phone_verification", {
    id: model.id({ prefix: "phv" }).primaryKey(),
    user_id: model.text().index(),
    phone_e164: model.text().index(),
    country_code: model.text().nullable(),
    provider: model.text(),
    provider_subject: model.text().nullable(),
    status: model.enum(["active", "replaced", "revoked"]).default("active"),
    verified_at: model.dateTime(),
    replaced_at: model.dateTime().nullable(),
    reason: model.text().nullable(),
  })
  .indexes([{ on: ["phone_e164"], unique: true, where: "status = 'active' AND deleted_at IS NULL" }])
