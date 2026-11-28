import { model } from "@medusajs/framework/utils"

/** Immutable snapshot of every published configuration (rollback source). */
export const WebsiteVersion = model.define("foulad_website_version", {
  id: model.id({ prefix: "sitev" }).primaryKey(),
  tenant_id: model.text().index(),
  version: model.number(),
  theme_id: model.text(),
  theme_version: model.number(),
  config: model.json(),
  published_by: model.text(),
  note: model.text().nullable(),
}).indexes([{ on: ["tenant_id", "version"], unique: true, where: "deleted_at IS NULL" }])
