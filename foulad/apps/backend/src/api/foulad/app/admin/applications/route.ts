import { appRoute } from "../../_route"
import { APP_ACCESS_MODULE } from "../../../../../modules/app-access"
import { TENANT_MODULE } from "../../../../../modules/tenant"

/** GET /foulad/app/admin/applications?status=pending — the waiting list (super admin). Oldest first = queue order. */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const status = (req.query.status as string) || "pending"
  const rows = await (req.scope as any).resolve(APP_ACCESS_MODULE).listVendorApplications({ status }, { take: 200, order: { created_at: "ASC" } })
  const targets = rows.map((r: any) => r.target_tenant_id).filter(Boolean)
  const tenants = targets.length ? await (req.scope as any).resolve(TENANT_MODULE).listTenants({ id: targets }) : []
  return { applications: rows.map((r: any, i: number) => ({ ...r, queue_position: status === "pending" ? i + 1 : null, target_marketplace: tenants.find((t: any) => t.id === r.target_tenant_id)?.name ?? null })) }
})
