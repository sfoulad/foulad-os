import { model } from "@medusajs/framework/utils"

/**
 * A configurable Sedra plan: which modules and features a business may use, and limits.
 * Prices are configuration (not code) and may be empty; billing is a separate domain.
 */
export const Plan = model
  .define("foulad_plan", {
    id: model.id({ prefix: "plan" }).primaryKey(),
    code: model.text().index(),
    version: model.number().default(1),
    name: model.text(),
    description: model.text().nullable(),
    status: model.enum(["active", "retired"]).default("active"),
    is_default: model.boolean().default(false),
    entitlements: model.json(),
    prices: model.json().nullable(),
    // commercial | sandbox | internal_test | development. Null = unclassified, never treated as commercial.
    classification: model.text().nullable(),
    display_name: model.text().nullable(),
  })
  .indexes([{ on: ["code", "version"], unique: true, where: "deleted_at IS NULL" }])
