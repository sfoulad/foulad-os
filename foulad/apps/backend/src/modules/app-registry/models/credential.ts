import { model } from "@medusajs/framework/utils"

/**
 * A secret a business entered for an installed app (for example the business's key at the external service).
 * Stored only as AES-256-GCM ciphertext (lib/foulad/secret-box.ts, SEDRA_SECRETS_KEY) bound to the business and
 * installation. Write-only: no API, MCP tool or app response returns it; `fingerprint` lets owners tell values apart.
 */
export const AppCredential = model
  .define("foulad_app_credential", {
    id: model.id({ prefix: "appc" }).primaryKey(),
    tenant_id: model.text().index(),
    installation_id: model.text().index(),
    field: model.text(),
    secret_box: model.text(),
    secret_key_id: model.text(),
    fingerprint: model.text(),
    updated_by: model.text(),
  })
  .indexes([{ on: ["installation_id", "field"], unique: true, where: "deleted_at IS NULL" }])
