import { model } from "@medusajs/framework/utils"

/**
 * A business's own payment gateway account (MERCHANT commerce payments). Non-secret settings live in
 * `config`; secrets are stored only as AES-256-GCM ciphertext (`secret_box`) whose key is held outside
 * the database. Secrets are write-only: no API, MCP tool or app response ever returns them.
 */
export const MerchantPaymentAccount = model
  .define("foulad_merchant_payment_account", {
    id: model.id({ prefix: "mpa" }).primaryKey(),
    tenant_id: model.text().index(),
    provider: model.text(),
    mode: model.enum(["sandbox", "live"]).default("sandbox"),
    status: model.enum(["draft", "configured", "verified", "enabled", "disabled", "failed", "removed"]).default("draft"),
    display_name: model.text().nullable(),
    config: model.json(),
    secret_box: model.text().nullable(),
    secret_key_id: model.text().nullable(),
    secret_fields: model.json().nullable(),
    secrets_updated_at: model.dateTime().nullable(),
    verified_at: model.dateTime().nullable(),
    enabled_at: model.dateTime().nullable(),
    last_error: model.text().nullable(),
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "provider", "mode"], unique: true, where: "deleted_at IS NULL AND status <> 'removed'" }])
