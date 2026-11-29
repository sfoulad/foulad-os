import { model } from "@medusajs/framework/utils"

/**
 * Geographic reference unit of a country's address system (Bahrain: a block). Holds an approximate centre and
 * radius, the governorate and an optional area name. Built from authorized open data; area names are curated by
 * Platform Admin. Never personal data.
 */
export const GeoArea = model
  .define("foulad_geo_area", {
    id: model.id({ prefix: "garea" }).primaryKey(),
    country_code: model.text(),
    unit: model.text().default("block"),
    code: model.text(),
    area_name: model.text().nullable(),
    area_name_ar: model.text().nullable(),
    region: model.text().nullable(),
    region_ar: model.text().nullable(),
    lat: model.float().nullable(),
    lng: model.float().nullable(),
    radius_m: model.number().nullable(),
    evidence_points: model.number().default(0),
    source: model.text(),
    source_extracted_at: model.dateTime().nullable(),
    curated_by: model.text().nullable(),
  })
  .indexes([{ on: ["country_code", "unit", "code"], unique: true, where: "deleted_at IS NULL" }])
