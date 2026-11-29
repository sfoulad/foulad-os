import { MedusaService } from "@medusajs/framework/utils"
import { App } from "./models/app"
import { AppVersion } from "./models/app-version"
import { AppInstallation } from "./models/installation"
import { AppGrant } from "./models/grant"
import { AppCredential } from "./models/credential"
import { AppWebhook } from "./models/webhook"
import { AppDelivery } from "./models/delivery"
import { AppInstallationEvent } from "./models/installation-event"

class AppRegistryModuleService extends MedusaService({
  App,
  AppVersion,
  AppInstallation,
  AppGrant,
  AppCredential,
  AppWebhook,
  AppDelivery,
  AppInstallationEvent,
}) {}

export default AppRegistryModuleService
