import { model } from "@medusajs/framework/utils"

/** A business module (commerce, reservations, ...) enabled for one business. Disabling never deletes business records. */
export const BusinessModule = model
  .define("foulad_business_module", {
    id: model.id({ prefix: "bmod" }).primaryKey(),
    tenant_id: model.text().index(),
    module_id: model.text().index(),
    status: model.enum(["enabled", "disabled"]).default("enabled"),
    config: model.json().nullable(),
    enabled_at: model.dateTime().nullable(),
    disabled_at: model.dateTime().nullable(),
    changed_by: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "module_id"], unique: true, where: "deleted_at IS NULL" }])
