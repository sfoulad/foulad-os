import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import CustomerModule from "@medusajs/medusa/customer"

// Many-to-many: customer identity is platform-global; a customer can shop at several tenants.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: true },
  { linkable: CustomerModule.linkable.customer, isList: true }
)
