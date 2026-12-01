import { model } from "@medusajs/framework/utils"

/** A business's website: theme, editable draft and the currently published configuration. */
export const Website = model.define("foulad_website", {
  id: model.id({ prefix: "site" }).primaryKey(),
  tenant_id: model.text().unique(),
  theme_id: model.text(),
  theme_version: model.number().default(1),
  draft: model.json(),
  published: model.json().nullable(),
  published_version: model.number().default(0),
  published_at: model.dateTime().nullable(),
  preview_token_hash: model.text().nullable(),
  preview_expires_at: model.dateTime().nullable(),
  /** Free default address: https://sedra.one/<address>. Unique across businesses. */
  address: model.text().unique().nullable(),
  /** Earlier addresses that now redirect (301) to the current one. */
  address_aliases: model.json().nullable(),
  /** Who last changed the draft ({ type, id, name, at, channel }), so the team can review AI-made drafts. */
  draft_changed_by: model.json().nullable(),
  /** What the current preview token shows ({ theme_id?, theme_version? }); null shows the draft as it is. */
  preview_params: model.json().nullable(),
})
