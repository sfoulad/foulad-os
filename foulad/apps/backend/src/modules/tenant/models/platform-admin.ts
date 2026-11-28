import { model } from "@medusajs/framework/utils"

/** Medusa admin users allowed to use the un-scoped core Admin API/dashboard. */
export const PlatformAdmin = model.define("foulad_platform_admin", {
  id: model.id({ prefix: "padm" }).primaryKey(),
  user_id: model.text().unique(),
})
