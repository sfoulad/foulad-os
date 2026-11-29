import { MedusaService } from "@medusajs/framework/utils"
import { Website } from "./models/site"
import { WebsiteVersion } from "./models/version"
import { Domain } from "./models/domain"
import { MediaAsset } from "./models/media-asset"

class WebsiteModuleService extends MedusaService({ Website, WebsiteVersion, Domain, MediaAsset }) {}

export default WebsiteModuleService
