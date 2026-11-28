import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import ProductModule from "@medusajs/medusa/product"

// A tenant owns many products; each product belongs to at most one tenant.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: ProductModule.linkable.product, isList: true }
)
