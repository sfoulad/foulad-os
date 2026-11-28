import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import SalesChannelModule from "@medusajs/medusa/sales-channel"

// A tenant owns many salesChannels; each salesChannel belongs to at most one tenant.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: SalesChannelModule.linkable.salesChannel, isList: true }
)
