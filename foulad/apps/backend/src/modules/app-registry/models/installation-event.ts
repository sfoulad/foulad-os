import { model } from "@medusajs/framework/utils"

/** Lifecycle history of an installation (installed, configured, activated, permissions changed, ...). No secrets. */
export const AppInstallationEvent = model.define("foulad_app_installation_event", {
  id: model.id({ prefix: "apev" }).primaryKey(),
  tenant_id: model.text().index(),
  installation_id: model.text().index(),
  kind: model.text(),
  actor: model.text().nullable(),
  detail: model.json().nullable(),
})
