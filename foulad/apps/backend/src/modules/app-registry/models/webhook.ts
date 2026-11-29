import { model } from "@medusajs/framework/utils"

/**
 * Where an installation receives events. The URL comes from the app's reviewed manifest (never from AI input).
 * The signing secret is sealed with the platform secret key (Standard Webhooks, HMAC-SHA256).
 */
export const AppWebhook = model.define("foulad_app_webhook", {
  id: model.id({ prefix: "apwh" }).primaryKey(),
  tenant_id: model.text().index(),
  installation_id: model.text().index(),
  url: model.text(),
  events: model.json(),
  secret_box: model.text(),
  secret_key_id: model.text(),
  status: model.enum(["active", "paused", "disabled"]).default("active"),
  consecutive_failures: model.number().default(0),
  disabled_reason: model.text().nullable(),
})
