import { MedusaService } from "@medusajs/framework/utils"
import { Tenant } from "./models/tenant"
import { TenantMember } from "./models/tenant-member"
import { PlatformAdmin } from "./models/platform-admin"
import { ApiClient } from "./models/api-client"
import { CustomerRelationship } from "./models/customer-relationship"
import { WishlistItem } from "./models/wishlist-item"

class TenantModuleService extends MedusaService({
  Tenant,
  TenantMember,
  PlatformAdmin,
  ApiClient,
  CustomerRelationship,
  WishlistItem,
}) {}

export default TenantModuleService
