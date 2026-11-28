import type { MedusaRequest } from "@medusajs/framework/http"
import { TenantScope } from "../../../lib/foulad/scope"
import { FouladError } from "../../../lib/foulad/errors"
import { TENANT_MODULE } from "../../../modules/tenant"

/** Resolves the tenant from the publishable API key's sales channel (set by Medusa's store middleware). */
export async function storeTenant(req: MedusaRequest) {
  const scIds = (req as any).publishable_key_context?.sales_channel_ids ?? []
  for (const sc of scIds) {
    const tenantId = await TenantScope.tenantOfSalesChannel(req.scope, sc)
    if (tenantId) {
      const t = await (req.scope as any).resolve(TENANT_MODULE).retrieveTenant(tenantId)
      if (t.status !== "active") throw new FouladError("forbidden", "This store is not available")
      return { tenant: t, salesChannelIds: scIds as string[] }
    }
  }
  throw new FouladError("not_found", "No business is attached to this publishable key")
}
