import { MedusaService } from "@medusajs/framework/utils"
import { Vendor } from "./models/vendor"
import { VendorOrder } from "./models/vendor-order"

class MarketplaceModuleService extends MedusaService({ Vendor, VendorOrder }) {}
export default MarketplaceModuleService
