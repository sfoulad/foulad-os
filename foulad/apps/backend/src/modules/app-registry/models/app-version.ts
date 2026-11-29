import { model } from "@medusajs/framework/utils"

/** An immutable manifest version of an app. Published versions are never edited; a change is a new version. */
export const AppVersion = model
  .define("foulad_app_version", {
    id: model.id({ prefix: "appv" }).primaryKey(),
    app_id: model.text().index(),
    version: model.text(),
    manifest: model.json(),
    manifest_hash: model.text(),
    status: model.enum(["draft", "submitted", "approved", "rejected", "published", "deprecated", "withdrawn"]).default("draft"),
    review: model.json().nullable(),
    published_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["app_id", "version"], unique: true, where: "deleted_at IS NULL" }])
