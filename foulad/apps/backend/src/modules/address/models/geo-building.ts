import { model } from "@medusajs/framework/utils"

/**
 * Building-level location cache: where a structured address (Bahrain: building, road, block) is on the map.
 * Built from an official locator when authorized, or from map pins that people confirmed. Stores no person, order
 * or customer reference. Confirmations within 75 m agree; a far-away confirmation marks the entry disputed.
 */
export const GeoBuilding = model
  .define("foulad_geo_building", {
    id: model.id({ prefix: "gbld" }).primaryKey(),
    country_code: model.text(),
    key: model.text(),
    lat: model.float(),
    lng: model.float(),
    confirmations: model.number().default(1),
    status: model.enum(["single", "confirmed", "official", "disputed"]).default("single"),
    source: model.text(),
    last_confirmed_at: model.dateTime(),
  })
  .indexes([{ on: ["country_code", "key"], unique: true, where: "deleted_at IS NULL" }])
