import { defineLink } from "@medusajs/framework/utils"
import TenantModule from "../modules/tenant"
import ApiKeyModule from "@medusajs/medusa/api-key"

// A tenant owns many apiKeys; each apiKey belongs to at most one tenant.
export default defineLink(
  { linkable: TenantModule.linkable.fouladTenant, isList: false },
  { linkable: ApiKeyModule.linkable.apiKey, isList: true }
)
