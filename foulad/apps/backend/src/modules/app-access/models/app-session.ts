import { model } from "@medusajs/framework/utils"

/** Refresh-token session for the mobile app. Only a hash of the refresh token is stored; tokens rotate on use. */
export const AppSession = model.define("foulad_app_session", {
  id: model.id({ prefix: "ases" }).primaryKey(),
  user_id: model.text().index(),
  refresh_hash: model.text().unique(),
  expires_at: model.dateTime(),
  revoked_at: model.dateTime().nullable(),
  device_name: model.text().nullable(),
  provider: model.text(),
  last_used_at: model.dateTime().nullable(),
})
