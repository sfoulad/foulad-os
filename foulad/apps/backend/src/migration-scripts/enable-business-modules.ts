import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BUSINESS_MODULE } from "../modules/business"
import { TENANT_MODULE } from "../modules/tenant"
import { DEVICE_MODULE } from "../modules/device"

/**
 * One-time data migration for business modules:
 *  - a non-commercial default "development" plan (no prices) so existing businesses keep their features;
 *  - commerce.physical for every business, marketplace for marketplace businesses, devices.vending where devices exist.
 * Idempotent; never blocks startup.
 */
export default async function enableBusinessModules({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const svc: any = container.resolve(BUSINESS_MODULE)
    const [plan] = await svc.listPlans({ code: "development" }, { take: 1 })
    if (!plan) {
      await svc.createPlans({
        code: "development", version: 1, name: "Development (no charge)", is_default: true, status: "active", prices: null,
        description: "Default for the development environment. Not a commercial plan; prices are configured separately.",
        entitlements: {
          modules: { "commerce.physical": true, marketplace: true, "devices.vending": true, reservations: true },
          features: { website_publishing: true, custom_domains: true, marketplace_participation: true, ai_integrations: true, advanced_reporting: true },
          limits: { staff: null, stores: null, locations: null },
        },
      })
    }
    const tenants = await (container.resolve(TENANT_MODULE) as any).listTenants({}, { take: 10000 })
    const devices = await (container.resolve(DEVICE_MODULE) as any).listDevices({}, { take: 10000 })
    const existing = await svc.listBusinessModules({}, { take: 100000 })
    const has = (t: string, m: string) => existing.some((r: any) => r.tenant_id === t && r.module_id === m)
    const rows: any[] = []
    for (const t of tenants) {
      const want = ["commerce.physical", ...(t.mode === "marketplace" ? ["marketplace"] : []), ...(devices.some((d: any) => d.tenant_id === t.id) ? ["devices.vending"] : [])]
      for (const m of want) if (!has(t.id, m)) rows.push({ tenant_id: t.id, module_id: m, status: "enabled", enabled_at: new Date(), changed_by: "system:migration" })
    }
    if (rows.length) await svc.createBusinessModules(rows)
    logger.info(`[sedra] business modules: ${rows.length} enabled for ${tenants.length} businesses`)
  } catch (e: any) {
    logger.error(`[sedra] enable-business-modules failed (startup continues): ${e?.message ?? e}`)
  }
}
