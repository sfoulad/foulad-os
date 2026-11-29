import { model } from "@medusajs/framework/utils"

/**
 * A business's media library entry (public storefront images only; private receipts never live here).
 * Content-addressed: one row per business and sha256 of the original bytes, so the same image uploaded twice
 * is stored once and shared by every reference. Optimised WebP variants (480, 960, 1600 px wide) are stored
 * next to the original at <base>-w<width>.webp. Sizes count against the business's storage allowance.
 */
export const MediaAsset = model
  .define("foulad_media_asset", {
    id: model.id({ prefix: "med" }).primaryKey(),
    tenant_id: model.text().index(),
    sha256: model.text(),
    url: model.text(),
    content_type: model.text(),
    width: model.number().nullable(),
    height: model.number().nullable(),
    bytes: model.number(),
    total_bytes: model.number(),
    variants: model.json().nullable(),
    alt: model.json().nullable(),
    title: model.text().nullable(),
    tags: model.json().nullable(),
    source: model.text().default("upload"),
    source_url: model.text().nullable(),
    uploaded_by: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "sha256"], unique: true, where: "deleted_at IS NULL" }])
