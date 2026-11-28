import { MedusaService } from "@medusajs/framework/utils"
import { Website } from "./models/site"
import { WebsiteVersion } from "./models/version"
import { Domain } from "./models/domain"

class WebsiteModuleService extends MedusaService({ Website, WebsiteVersion, Domain }) {}

export default WebsiteModuleService
