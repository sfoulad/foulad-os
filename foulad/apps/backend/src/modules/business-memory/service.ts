import { MedusaService } from "@medusajs/framework/utils"
import { MemoryEntry } from "./models/memory-entry"
import { BusinessObjective } from "./models/objective"
import { BusinessDecision } from "./models/decision"
import { BusinessActivity } from "./models/activity"

class BusinessMemoryModuleService extends MedusaService({ MemoryEntry, BusinessObjective, BusinessDecision, BusinessActivity }) {}

export default BusinessMemoryModuleService
