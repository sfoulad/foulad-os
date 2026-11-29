import { model } from "@medusajs/framework/utils"

/** On-demand business registry lookups (cached, dated, attributed). Never a copy of the registry. */
export const RegistryLookup = model
  .define("foulad_registry_lookup", {
    id: model.id({ prefix: "rlk" }).primaryKey(),
    country_code: model.text(),
    registration_number: model.text(),
    branch_number: model.text().nullable(),
    provider: model.text(),
    outcome: model.enum(["found", "not_found", "unavailable", "manual_only"]),
    result: model.json().nullable(),
    fetched_at: model.dateTime(),
    expires_at: model.dateTime(),
    requested_by: model.text().nullable(),
  })
  .indexes([{ on: ["country_code", "registration_number", "branch_number"] }])
