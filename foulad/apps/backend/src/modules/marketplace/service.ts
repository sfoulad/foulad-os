import { MedusaService } from "@medusajs/framework/utils"
import { Vendor } from "./models/vendor"
import { VendorOrder } from "./models/vendor-order"
import { MarketplaceParticipation } from "./models/participation"
import { MarketplaceListing } from "./models/listing"

class MarketplaceModuleService extends MedusaService({ Vendor, VendorOrder, MarketplaceParticipation, MarketplaceListing }) {}
export default MarketplaceModuleService
