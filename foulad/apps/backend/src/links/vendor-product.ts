import { defineLink } from "@medusajs/framework/utils"
import MarketplaceModule from "../modules/marketplace"
import ProductModule from "@medusajs/medusa/product"

// A marketplace vendor owns many products; each product has at most one vendor.
export default defineLink(
  { linkable: MarketplaceModule.linkable.fouladVendor, isList: false },
  { linkable: ProductModule.linkable.product, isList: true }
)
