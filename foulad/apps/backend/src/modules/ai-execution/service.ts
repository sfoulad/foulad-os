import { MedusaService } from "@medusajs/framework/utils"
import { AiRun } from "./models/run"
import { AiExecutionControl } from "./models/control"

class AiExecutionModuleService extends MedusaService({ AiRun, AiExecutionControl }) {}

export default AiExecutionModuleService
