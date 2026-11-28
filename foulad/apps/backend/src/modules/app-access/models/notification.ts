import { model } from "@medusajs/framework/utils"

/** In-app notification inbox entry. Written for every notification, whether or not a push was delivered. */
export const AppNotification = model.define("foulad_app_notification", {
  id: model.id({ prefix: "ntf" }).primaryKey(),
  user_id: model.text().index(),
  tenant_id: model.text().index().nullable(),
  type: model.text().index(),
  title: model.text(),
  body: model.text(),
  data: model.json().nullable(),
  push_status: model.enum(["sent", "no_device", "not_configured", "failed"]).default("no_device"),
  read_at: model.dateTime().nullable(),
})
