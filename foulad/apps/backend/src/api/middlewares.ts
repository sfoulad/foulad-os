import { authenticate, defineMiddlewares } from "@medusajs/framework/http"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { isPlatformAdmin } from "../lib/foulad/actor"
import { TenantScope } from "../lib/foulad/scope"

/**
 * Core Medusa Admin routes are NOT tenant-aware, so they are reserved for
 * platform administrators. Merchant staff and agents use the tenant-scoped
 * Foulad API (/admin/foulad/*, /foulad/agent/*). The small allow-list lets the
 * dashboard shell load for merchant users so they can reach Foulad OS pages.
 */
const SHELL_GETS = [/^\/admin\/users\/me$/, /^\/admin\/stores(\/|$)/, /^\/admin\/feature-flags/, /^\/admin\/notifications/, /^\/admin\/locales/, /^\/admin\/views/, /^\/admin\/settings/, /^\/admin\/plugins/]
const UNGUARDED = [/^\/admin\/foulad(\/|$)/, /^\/admin\/invites\/accept/]
const userAuth = authenticate("user", ["session", "bearer"])

async function platformAdminGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const path = req.originalUrl.split("?")[0]
  if (UNGUARDED.some((r) => r.test(path))) return next()
  userAuth(req, res, async (err?: any) => {
    if (err) return next(err)
    const ctx = (req as any).auth_context
    if (!ctx) return // authenticate already responded 401
    if (req.method === "GET" && SHELL_GETS.some((r) => r.test(path))) return next()
    try {
      if (ctx.actor_type === "user" && (await isPlatformAdmin(req.scope, ctx.actor_id))) return next()
      res.status(403).json({ type: "not_allowed", message: "Core Admin API is restricted to platform administrators. Use the Foulad OS tenant API." })
    } catch (e) {
      next(e)
    }
  })
}

/** A promotion code may only be applied to carts of the tenant that owns it. */
async function tenantPromotionGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const codes: string[] = (req.body as any)?.promo_codes ?? []
    if (!codes.length) return next()
    const query = (req.scope as any).resolve(ContainerRegistrationKeys.QUERY)
    const { data: [cart] } = await query.graph({ entity: "cart", fields: ["sales_channel_id"], filters: { id: req.params.id } })
    if (!cart) return next()
    const tenantId = await TenantScope.tenantOfSalesChannel(req.scope, cart.sales_channel_id)
    const promos = await (req.scope as any).resolve(Modules.PROMOTION).listPromotions({ code: codes })
    const allowed = tenantId ? await TenantScope.promotionIds(req.scope, tenantId) : []
    if (promos.some((p: any) => !allowed.includes(p.id))) {
      return res.status(400).json({ type: "invalid_data", message: "The promotion code is not valid for this store." })
    }
    next()
  } catch (e) {
    next(e)
  }
}

export default defineMiddlewares({
  routes: [
    { matcher: "/admin*", middlewares: [platformAdminGuard] },
    { matcher: "/store/foulad/orders", methods: ["GET"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    { matcher: "/store/foulad/customers/link", methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    { matcher: "/store/carts/:id/promotions", methods: ["POST"], middlewares: [tenantPromotionGuard] },
  ],
})
