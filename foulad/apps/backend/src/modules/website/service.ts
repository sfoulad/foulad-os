import { MedusaService } from "@medusajs/framework/utils"
import { Website } from "./models/site"
import { WebsiteVersion } from "./models/version"
import { Domain } from "./models/domain"
import { MediaAsset } from "./models/media-asset"
import { ThemeFavourite } from "./models/theme-favourite"
import { WebsiteSchedule } from "./models/schedule"

class WebsiteModuleService extends MedusaService({ Website, WebsiteVersion, Domain, MediaAsset, ThemeFavourite, WebsiteSchedule }) {}

export default WebsiteModuleService
