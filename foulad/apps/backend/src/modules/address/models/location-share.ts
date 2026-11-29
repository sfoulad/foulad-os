import { model } from "@medusajs/framework/utils"

/**
 * Secure, expiring, revocable link to one order's delivery location (for a courier or driver). Only a hash of the
 * token is stored. Contact details are included only when the business chose to share them.
 */
export const LocationShare = model.define("foulad_location_share", {
  id: model.id({ prefix: "lshr" }).primaryKey(),
  token_hash: model.text().unique(),
  tenant_id: model.text().index(),
  order_id: model.text().index(),
  include_contact: model.boolean().default(false),
  created_by: model.text(),
  expires_at: model.dateTime(),
  revoked_at: model.dateTime().nullable(),
  views: model.number().default(0),
  last_viewed_at: model.dateTime().nullable(),
})
