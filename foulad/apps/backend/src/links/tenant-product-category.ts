import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import ProductModule from "@medusajs/medusa/product"

// Medusa categories are global; this link gives each tenant its own category tree.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: ProductModule.linkable.productCategory, isList: true }
)
