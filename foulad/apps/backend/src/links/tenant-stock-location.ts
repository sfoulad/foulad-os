import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import StockLocationModule from "@medusajs/medusa/stock-location"

// A tenant owns many stockLocations; each stockLocation belongs to at most one tenant.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: StockLocationModule.linkable.stockLocation, isList: true }
)
