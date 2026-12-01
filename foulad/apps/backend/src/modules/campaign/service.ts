import { MedusaService } from "@medusajs/framework/utils"
import { Campaign } from "./models/campaign"
import { CampaignEvent } from "./models/campaign-event"

class CampaignModuleService extends MedusaService({ Campaign, CampaignEvent }) {}

export default CampaignModuleService
