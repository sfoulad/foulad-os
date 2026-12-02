import { MedusaService } from "@medusajs/framework/utils"
import { WorkforceSkillSetting } from "./models/skill-setting"
import { WorkforceEpisode } from "./models/episode"
import { WorkforceRun } from "./models/run"

class WorkforceModuleService extends MedusaService({ WorkforceSkillSetting, WorkforceEpisode, WorkforceRun }) {}

export default WorkforceModuleService
