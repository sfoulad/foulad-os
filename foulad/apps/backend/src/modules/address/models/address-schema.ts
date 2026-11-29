import { model } from "@medusajs/framework/utils"

/** Country address schema overrides set by Platform Admin (code ships safe defaults). */
export const AddressSchemaConfig = model.define("foulad_address_schema", {
  id: model.id({ prefix: "aschm" }).primaryKey(),
  country_code: model.text().unique(),
  schema: model.json(),
  updated_by: model.text().nullable(),
})
