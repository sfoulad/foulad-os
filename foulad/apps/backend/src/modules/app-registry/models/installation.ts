import { model } from "@medusajs/framework/utils"

/**
 * One business's installation of one app. Everything an app may do in a business hangs off this row; another
 * business's installation of the same app is a different row with its own grants, credentials and webhooks.
 * `config` holds non-secret settings only. The app's access to Sedra is an ordinary scoped API client
 * (`api_client_id`, kind "integration"), so revocation, audit and rate limits are the existing ones.
 */
export const AppInstallation = model
  .define("foulad_app_installation", {
    id: model.id({ prefix: "appi" }).primaryKey(),
    tenant_id: model.text().index(),
    app_id: model.text().index(),
    app_slug: model.text(),
    version_id: model.text(),
    version: model.text(),
    status: model.enum(["pending_configuration", "inactive", "active", "deactivated", "suspended", "uninstalled"]).default("pending_configuration"),
    config: model.json(),
    api_client_id: model.text().nullable(),
    installed_by: model.text(),
    activated_at: model.dateTime().nullable(),
    deactivated_at: model.dateTime().nullable(),
    uninstalled_at: model.dateTime().nullable(),
    health_status: model.enum(["unknown", "healthy", "degraded", "failing"]).default("unknown"),
    health_checked_at: model.dateTime().nullable(),
    health_detail: model.json().nullable(),
    last_error: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "app_id"], unique: true, where: "deleted_at IS NULL AND status <> 'uninstalled'" }])
