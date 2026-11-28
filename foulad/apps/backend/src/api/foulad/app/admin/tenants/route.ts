import { z } from "zod"
import { appRoute } from "../../_route"
import { provisionTenant } from "../../../../../lib/foulad/provision"
import { FouladError } from "../../../../../lib/foulad/errors"
import { TENANT_MODULE } from "../../../../../modules/tenant"

/** POST /foulad/app/admin/tenants — create a business (own store) or a marketplace (super admin). */
export const POST = appRoute(
  { superAdmin: true, body: z.object({ handle: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(40), name: z.string().min(1).max(120), mode: z.enum(["single", "marketplace"]).default("single"), default_locale: z.enum(["en", "ar"]).default("en") }) },
  async (req, b) => {
    const r = await provisionTenant(req.scope, { handle: b.handle, name: b.name, default_locale: b.default_locale })
    if (!r.created) throw new FouladError("conflict", "Handle already exists")
    const t = b.mode === "marketplace" ? await (req.scope as any).resolve(TENANT_MODULE).updateTenants({ id: r.tenant.id, mode: "marketplace", settings: { ...(r.tenant.settings ?? {}), accepting_vendors: true } }) : r.tenant
    return { tenant: { id: t.id, handle: t.handle, name: t.name, mode: t.mode }, publishable_key: (r as any).publishable_key }
  }
)
