import { MedusaService } from "@medusajs/framework/utils"
import { ErpBusiness } from "./models/erp-business"
import { ErpOutboxEvent } from "./models/erp-outbox-event"

class ErpModuleService extends MedusaService({ ErpBusiness, ErpOutboxEvent }) {}

export default ErpModuleService
