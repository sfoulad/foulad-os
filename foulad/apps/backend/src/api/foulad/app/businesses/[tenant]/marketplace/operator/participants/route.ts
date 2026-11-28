import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { MARKETPLACE_MODULE } from "../../../../../../../../modules/marketplace"
import { TENANT_MODULE } from "../../../../../../../../modules/tenant"

/** GET …/marketplace/operator/participants?status= — businesses applying to or selling in THIS marketplace (operator: manager+). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const m = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const status = (req.query as any).status
  const rows = await (req.scope as any).resolve(MARKETPLACE_MODULE).listMarketplaceParticipations({ marketplace_tenant_id: m.id, ...(status ? { status } : {}) }, { take: 500, order: { created_at: "ASC" } })
  const ts = rows.length ? await (req.scope as any).resolve(TENANT_MODULE).listTenants({ id: rows.map((r: any) => r.merchant_tenant_id) }, { take: 500 }) : []
  return { participants: rows.map((r: any) => ({ ...r, business: ((t) => (t ? { id: t.id, handle: t.handle, name: t.name, industry: t.industry ?? null } : null))(ts.find((t: any) => t.id === r.merchant_tenant_id)) })) }
})
