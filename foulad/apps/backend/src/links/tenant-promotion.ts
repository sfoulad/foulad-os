import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import PromotionModule from "@medusajs/medusa/promotion"

// A tenant owns many promotions; each promotion belongs to at most one tenant.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: PromotionModule.linkable.promotion, isList: true }
)
