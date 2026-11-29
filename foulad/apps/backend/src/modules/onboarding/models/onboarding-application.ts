import { model } from "@medusajs/framework/utils"

/**
 * A resumable self-service merchant registration. "data" holds the draft answers (personal details, business name,
 * industry, country, currency, timezone, activities, optional registration number). Provisioning is idempotent:
 * the client's idempotency key and the draft both lead to at most one business.
 */
export const OnboardingApplication = model
  .define("foulad_onboarding_application", {
    id: model.id({ prefix: "onb" }).primaryKey(),
    user_id: model.text().index(),
    status: model.enum(["draft", "provisioning", "provisioned", "failed", "abandoned"]).default("draft"),
    data: model.json().nullable(),
    terms: model.json().nullable(),
    idempotency_key: model.text().nullable(),
    request_hash: model.text().nullable(),
    tenant_id: model.text().nullable(),
    error: model.json().nullable(),
    provisioning_started_at: model.dateTime().nullable(),
    provisioned_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["user_id", "idempotency_key"], unique: true, where: "idempotency_key IS NOT NULL AND deleted_at IS NULL" }])
