import { MedusaService } from "@medusajs/framework/utils"
import { Website } from "./models/site"
import { WebsiteVersion } from "./models/version"
import { Domain } from "./models/domain"
import { MediaAsset } from "./models/media-asset"
import { PlatformDomain } from "./models/platform-domain"

class WebsiteModuleService extends MedusaService({ Website, WebsiteVersion, Domain, MediaAsset, PlatformDomain }) {}

export default WebsiteModuleService
