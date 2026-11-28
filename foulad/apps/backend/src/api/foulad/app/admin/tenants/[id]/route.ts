import { z } from "zod"
import { appRoute } from "../../../_route"
import { TENANT_MODULE } from "../../../../../../modules/tenant"
import { FouladError } from "../../../../../../lib/foulad/errors"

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
    return { tenant: { id: u.id, handle: u.handle, name: u.name, mode: u.mode, status: u.status, accepting_vendors: u.settings?.accepting_vendors ?? null } }
  }
)
