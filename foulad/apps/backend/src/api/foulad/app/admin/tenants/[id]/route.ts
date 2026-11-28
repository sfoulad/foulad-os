import { z } from "zod"
import { appRoute } from "../../../_route"
import { TENANT_MODULE } from "../../../../../../modules/tenant"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { TenantScope } from "../../../../../../lib/foulad/scope"
import { syncMarketplaceModule } from "../../../../../../lib/foulad/business-modules"
import { DEVICE_MODULE } from "../../../../../../modules/device"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** GET /sedra/app/admin/tenants/:id — store directory detail: configuration, team, channels, domains, devices, credentials, counts. */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const s = req.scope as any
  const svc = s.resolve(TENANT_MODULE)
  const [t] = await svc.listTenants(String(req.params.id).startsWith("ten_") ? { id: req.params.id } : { handle: req.params.id }, { take: 1 })
  if (!t) throw new FouladError("not_found", "Business not found")
  const [members, clients, devices, scIds] = await Promise.all([
    svc.listTenantMembers({ tenant_id: t.id }, { take: 1000 }),
    svc.listTenantMembers({ tenant_id: t.id, actor_type: "api_client" }, { take: 1000 }),
    s.resolve(DEVICE_MODULE).listDevices({ tenant_id: t.id }, { take: 1000 }),
    TenantScope.salesChannelIds(s, t.id),
  ])
  const { data: channels } = await s.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "sales_channel", fields: ["id", "name", "is_disabled"], filters: { id: scIds } })
  const counts = async (table: string) => Number((await s.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`select count(*)::int as n from ${table} where foulad_tenant_id = ? and deleted_at is null`, [t.id])).rows[0].n)
  return {
    tenant: {
      id: t.id, handle: t.handle, name: t.name, status: t.status, mode: t.mode, default_locale: t.default_locale, supported_locales: t.supported_locales,
      currency_code: t.default_currency_code, timezone: t.timezone, domains: t.domains?.hosts ?? [], settings: { accepting_vendors: t.settings?.accepting_vendors ?? null, payment_providers: t.settings?.payment_providers ?? [] },
      created_at: t.created_at,
    },
    team: { people: members.filter((m: any) => m.actor_type === "user").map((m: any) => ({ user_id: m.actor_id, role: m.role, vendor_id: m.vendor_id })), ai_and_integrations: clients.length },
    sales_channels: channels.map((c: any) => ({ id: c.id, name: c.name, disabled: c.is_disabled })),
    devices: devices.map((d: any) => ({ id: d.id, code: d.code, status: d.status, last_seen_at: d.last_seen_at })),
    counts: { products: await counts("foulad_tenant_foulad_tenant_product_product"), customers: await counts("foulad_tenant_foulad_tenant_customer_customer") },
  }
})

/** POST /foulad/app/admin/tenants/:id { mode?, status?, accepting_vendors? } — switch marketplace mode, suspend (super admin). */
export const POST = appRoute(
  { superAdmin: true, body: z.object({ mode: z.enum(["single", "marketplace"]).optional(), status: z.enum(["active", "suspended"]).optional(), accepting_vendors: z.boolean().optional() }) },
  async (req, b) => {
    const svc = (req.scope as any).resolve(TENANT_MODULE)
    const [t] = await svc.listTenants({ id: req.params.id }, { take: 1 })
    if (!t) throw new FouladError("not_found", "Business not found")
    const u = await svc.updateTenants({
      id: t.id, ...(b.mode ? { mode: b.mode } : {}), ...(b.status ? { status: b.status } : {}),
      ...(b.accepting_vendors !== undefined ? { settings: { ...(t.settings ?? {}), accepting_vendors: b.accepting_vendors } } : {}),
    })
    if (b.mode) await syncMarketplaceModule(req.scope, u.id, b.mode)
    return { tenant: { id: u.id, handle: u.handle, name: u.name, mode: u.mode, status: u.status, accepting_vendors: u.settings?.accepting_vendors ?? null } }
  }
)
