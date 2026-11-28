import { z } from "zod"
import { appRoute } from "../../_route"
import { FouladError } from "../../../../../lib/foulad/errors"
import { audit } from "../../../../../lib/foulad/admin-audit"
import { MODULES } from "../../../../../lib/foulad/business-modules"
import { BUSINESS_MODULE } from "../../../../../modules/business"

/** GET /sedra/app/admin/plans — every plan version (configuration, not code). */
export const GET = appRoute({ superAdmin: true }, async (req) => ({
  plans: await (req.scope as any).resolve(BUSINESS_MODULE).listPlans({}, { take: 500, order: { code: "ASC", version: "DESC" } }),
}))

const Ent = z.object({
  modules: z.record(z.string(), z.boolean()).default({}),
  features: z.record(z.string(), z.boolean()).default({}),
  limits: z.record(z.string(), z.number().int().min(0).nullable()).default({}),
}).strict()

/**
 * POST /sedra/app/admin/plans { code, name, description?, entitlements, prices?, is_default? }
 * Creates a NEW VERSION of a plan (older versions stay for businesses that use them). Prices are optional
 * configuration and are not charged by anything until platform billing is activated. Audited.
 */
export const POST = appRoute(
  { superAdmin: true, limit: 20, body: z.object({
    code: z.string().regex(/^[a-z0-9-]{2,40}$/), name: z.string().min(1).max(80), description: z.string().max(500).optional(),
    entitlements: Ent, prices: z.record(z.string(), z.unknown()).nullable().optional(), is_default: z.boolean().optional(),
  }).strict() },
  async (req, b, ctx) => {
    const unknown = Object.keys(b.entitlements.modules).filter((m) => !MODULES.some((d) => d.id === m))
    if (unknown.length) throw new FouladError("invalid_input", `Unknown modules: ${unknown.join(", ")}`)
    const svc = (req.scope as any).resolve(BUSINESS_MODULE)
    const prev = await svc.listPlans({ code: b.code }, { take: 1, order: { version: "DESC" } })
    if (b.is_default) {
      const defaults = await svc.listPlans({ is_default: true }, { take: 100 })
      if (defaults.length) await svc.updatePlans(defaults.map((p: any) => ({ id: p.id, is_default: false })))
    }
    const plan = await svc.createPlans({ ...b, version: (prev[0]?.version ?? 0) + 1, status: "active", prices: b.prices ?? null, is_default: !!b.is_default })
    await audit(req.scope, ctx!.actor, null, "admin.plans.create", "sensitive", b, { plan_id: plan.id, version: plan.version })
    return { plan }
  }
)
