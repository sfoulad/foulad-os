import { model } from "@medusajs/framework/utils"

/**
 * An app listed in the Sedra App Store (separate from the consumer Sedra Marketplace). First-party entries are
 * defined in code (lib/foulad/app-store/catalog.ts) and are not stored here; this table holds third-party and
 * private merchant apps. A private app belongs to one business (`owner_tenant_id`) and is never listed to others.
 */
export const App = model
  .define("foulad_app", {
    id: model.id({ prefix: "app" }).primaryKey(),
    slug: model.text(),
    name: model.json(),
    category: model.text(),
    distribution: model.enum(["public", "private", "unlisted"]).default("private"),
    owner_tenant_id: model.text().nullable(),
    developer: model.json(),
    status: model.enum(["draft", "in_review", "published", "suspended", "retired"]).default("draft"),
    latest_version_id: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([{ on: ["slug"], unique: true, where: "deleted_at IS NULL" }])
