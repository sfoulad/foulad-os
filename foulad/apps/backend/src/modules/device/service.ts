import { MedusaService } from "@medusajs/framework/utils"
import { Device } from "./models/device"
import { DeviceEvent } from "./models/device-event"
import { VendTransaction } from "./models/vend-transaction"

class DeviceModuleService extends MedusaService({ Device, DeviceEvent, VendTransaction }) {}

export default DeviceModuleService
