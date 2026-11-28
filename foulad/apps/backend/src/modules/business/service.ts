import { MedusaService } from "@medusajs/framework/utils"
import { BusinessModule } from "./models/business-module"
import { Plan } from "./models/plan"
import { EntitlementOverride } from "./models/entitlement-override"

class BusinessModuleService extends MedusaService({ BusinessModule, Plan, EntitlementOverride }) {}

export default BusinessModuleService
