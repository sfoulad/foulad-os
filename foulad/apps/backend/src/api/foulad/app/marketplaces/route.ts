import { appRoute } from "../_route"
import { TENANT_MODULE } from "../../../../modules/tenant"
import { isTestBusiness } from "../../../../lib/foulad/test-business"

/** GET /foulad/app/marketplaces — marketplaces currently accepting vendor applications (internal test marketplaces are never listed). */
export const GET = appRoute({}, async (req) => {
  const rows = await (req.scope as any).resolve(TENANT_MODULE).listTenants({ mode: "marketplace", status: "active" }, { take: 100, order: { name: "ASC" } })
  return { marketplaces: rows.filter((t: any) => t.settings?.accepting_vendors !== false && !isTestBusiness(t)).map((t: any) => ({ tenant_id: t.id, handle: t.handle, name: t.name, description: t.content?.seo_description ?? null, primary_color: t.theme?.colors?.primary ?? null })) }
})
