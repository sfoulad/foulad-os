import { model } from "@medusajs/framework/utils"

/**
 * A permission a business granted to an installed app: an API scope or an event subscription. Rows are never
 * edited except to revoke, so the history of who granted and revoked what stays visible.
 */
export const AppGrant = model.define("foulad_app_grant", {
  id: model.id({ prefix: "appg" }).primaryKey(),
  tenant_id: model.text().index(),
  installation_id: model.text().index(),
  kind: model.enum(["scope", "event"]),
  key: model.text(),
  sensitive: model.boolean().default(false),
  status: model.enum(["granted", "revoked"]).default("granted"),
  granted_by: model.text(),
  revoked_by: model.text().nullable(),
  revoked_at: model.dateTime().nullable(),
})
