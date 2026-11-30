import { authenticate, authorize, defineMiddlewares } from "@medusajs/framework/http"
import "../types/rbac"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { isPlatformAdmin } from "../lib/foulad/actor"
import { TenantScope } from "../lib/foulad/scope"
import { recordLegacyUse, successorPath } from "../lib/foulad/legacy"
import { setRootContainer } from "../lib/foulad/root-container"
import { assertCartCommercial, cartOfPaymentCollection, isSandboxTestCart, tenantsOfCart } from "../lib/foulad/onboarding/commercial-gate"
import { assertPaymentProviderAllowed, testBusinessMayUseProvider } from "../lib/foulad/sandbox-only"
import { sendError } from "../lib/foulad/http"
import { deliveryAddressCheck } from "../lib/foulad/address/delivery"
import { assertQaBookingPaymentAllowed, assertQaCheckoutAllowed } from "../lib/foulad/qa-customer"
import { adminInviteEmailGuard } from "../lib/foulad/admin-invite-guard"
import { checkoutSignInGuard, checkoutSignInSessionGuard } from "../lib/foulad/checkout-sign-in-guards"
import { phoneSessionView, requireSecondFactorFor, secondFactorRequired, type Purpose } from "../lib/foulad/shopper-phone/step-up"
import { customerTokenRefresh } from "../lib/foulad/customer-token-refresh"
import { assertDeliveryOptionsUsable, deliveryOptionRefusalBody, isDeliveryOptionRefusal } from "../lib/foulad/delivery-option-guard"

/**
 * Core Medusa Admin routes are NOT tenant-aware, so they are reserved for
 * platform administrators. Merchant staff and agents use the tenant-scoped
 * Foulad API (/admin/foulad/*, /foulad/agent/*). The small allow-list lets the
 * dashboard shell load for merchant users so they can reach Sedra pages.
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
      res.status(403).json({ type: "not_allowed", message: "Core Admin API is restricted to platform administrators. Use the Sedra app or API." })
    } catch (e) {
      next(e)
    }
  })
}

/**
 * CORS for the public Agent API so the developer portal's "Try it" can call it from the browser.
 * Only origins in DOCS_CORS (default https://developers.sedra.one) are allowed; no cookies are used
 * (bearer credentials only), so Allow-Credentials is never sent. Other /foulad/* surfaces stay closed.
 */
const DOCS_ORIGINS = (process.env.DOCS_CORS || "https://developers.sedra.one").split(",").map((s) => s.trim()).filter(Boolean)
function agentCors(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const origin = req.headers.origin
  if (origin && DOCS_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Vary", "Origin")
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
    res.setHeader("Access-Control-Allow-Headers", "authorization, content-type")
    res.setHeader("Access-Control-Max-Age", "600")
  }
  if (req.method === "OPTIONS") return res.status(204).end()
  next()
}

/** Legacy /foulad/* paths: still served, but marked deprecated and counted until clients migrate. */
function legacyPath(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const path = req.originalUrl.split("?")[0]
  res.setHeader("Deprecation", "true")
  res.setHeader("Link", `<${successorPath(path)}>; rel="successor-version"`)
  try {
    recordLegacyUse(path, req.headers["user-agent"] as string | undefined, (req.scope as any).resolve(ContainerRegistrationKeys.LOGGER))
  } catch {}
  next()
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

/** Commercial lock: unverified or expired businesses cannot complete checkout or start payments (every channel). */
async function commercialCartGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const cartId = req.params.id && req.path.includes("/carts/") ? req.params.id : await cartOfPaymentCollection(req.scope, req.params.id)
    if (!cartId) return next()
    if (req.path.endsWith("/complete") && (await isSandboxTestCart(req.scope, cartId))) return next()
    let tenants: string[] | undefined
    if (req.path.includes("/payment-sessions")) {
      const providerId = String((req.body as any)?.provider_id ?? "")
      if (/sandbox/.test(providerId)) return next()
      if (!testBusinessMayUseProvider(providerId)) {
        // S4: test businesses never start a live gateway session (sandbox and offline only). Strict: a failed
        // listings lookup fails closed instead of dropping a merchant; the result is reused for the commercial lock.
        tenants = await tenantsOfCart(req.scope, cartId, { strict: true })
        await assertPaymentProviderAllowed(req.scope, tenants, providerId)
      }
    }
    await assertCartCommercial(req.scope, cartId, "checkout", tenants)
    next()
  } catch (e) {
    sendError(res, e)
  }
}

/** QA shoppers (QA sign-in, or reserved test emails on production) check out and pay deposits only at test businesses. */
async function qaCustomerGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const pc = req.path.includes("/payment-collections/")
    const cartId = pc ? await cartOfPaymentCollection(req.scope, req.params.id) : req.params.id
    if (cartId) await assertQaCheckoutAllowed(req.scope, cartId)
    // A booking deposit's collection has no cart: its booking decides.
    else if (pc) await assertQaBookingPaymentAllowed(req.scope, req.params.id)
    next()
  } catch (e) {
    sendError(res, e)
  }
}

/** Structured delivery address at checkout (policy delivery_address_enforcement: off | warn | enforce). */
async function deliveryAddressGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    // Cart completion (/store/carts/:id/complete) and payment-session creation (/store/payment-collections/:id/
    // payment-sessions): checking before the session exists keeps hosted-redirect gateways from taking money for a
    // cart the completion hook would refuse. No-op unless the policy is "enforce".
    const cartId = req.path.includes("/payment-collections/") ? await cartOfPaymentCollection(req.scope, req.params.id) : req.params.id
    if (!cartId) return next()
    const r: any = await deliveryAddressCheck(req.scope, cartId)
    if (r.ok || r.enforcement !== "enforce") return next()
    return res.status(400).json({ ok: false, status: "error", type: "invalid_data", code: "delivery_address_incomplete", message: "Complete the delivery address (building, road, block and the map location).", error: { code: "invalid_input", details: { reason: r.reason } } })
  } catch (e) {
    sendError(res, e)
  }
}

/**
 * Delivery option still usable (exists, enabled, belongs to the cart's business or vendor, right pickup/delivery
 * kind, not a vending machine's option on a web cart): when one is added to a cart, when a payment session is opened
 * and when the cart completes (the completion hook checks again for webhook-driven completion). 409 with code
 * delivery_option_unavailable. Runs after the checkout sign-in guards, so a shopper who must sign in is asked to first. See lib/foulad/delivery-option-guard.ts.
 */
async function deliveryOptionGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const pc = req.path.includes("/payment-collections/")
    const cartId = pc ? await cartOfPaymentCollection(req.scope, req.params.id) : req.params.id
    if (!cartId) return next()
    const adding = req.path.endsWith("/shipping-methods")
    const optionId = adding ? String((req.body as any)?.option_id ?? "") : ""
    if (adding && !optionId) return next() // the route's own validation answers a missing option_id
    await assertDeliveryOptionsUsable(req.scope, cartId, adding ? [optionId] : undefined)
    next()
  } catch (e) {
    if (isDeliveryOptionRefusal(e)) return res.status(409).json(deliveryOptionRefusalBody(e))
    sendError(res, e)
  }
}

// Checkout authentication policy guards: lib/foulad/checkout-sign-in-guards.ts (ADR 0016).

/**
 * ADR 0018: stock and Sedra /store routes that show or change an account's history cannot filter by time, so a phone
 * session whose window does not cover the whole account gets 403 step_up_required there (step up first).
 */
const phoneSessionGuard = (purpose: Purpose) => async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const ac = (req as any).auth_context
  if (ac?.actor_type !== "customer" || !ac.actor_id) return next()
  try {
    // "history" here means the whole history (no filtering possible): refused while the phone window does not cover
    // the whole account. Other sessions pass (no recency rule on reads).
    if (purpose === "history") {
      const v = await phoneSessionView(req as any, ac.actor_id)
      if (v.phone && v.since !== null) throw secondFactorRequired("history")
    } else await requireSecondFactorFor(req as any, ac.actor_id, purpose)
    next()
  } catch (e) {
    sendError(res, e)
  }
}
const customerAuth = authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })
const PHONE_GATED: [string, string[], Purpose][] = [
  ["/store/customers/me", ["GET"], "history"],
  ["/store/customers/me", ["POST"], "change"],
  ["/store/customers/me/addresses*", ["GET"], "history"],
  ["/store/customers/me/addresses*", ["POST", "DELETE"], "change"],
  ["/store/orders", ["GET"], "history"],
  ["/store/sedra/orders", ["GET"], "history"],
  ["/store/foulad/orders", ["GET"], "history"],
  ["/store/sedra/account", ["GET"], "history"],
  ["/store/foulad/account", ["GET"], "history"],
  ["/store/sedra/account/data-export", ["GET"], "export"],
  ["/store/foulad/account/data-export", ["GET"], "export"],
  ["/store/sedra/account/delete-request", ["POST"], "delete"],
  ["/store/foulad/account/delete-request", ["POST"], "delete"],
  // Bookings of the account (a guest booking by token is not a customer session and is not affected).
  ...["/store/sedra", "/store/foulad"].flatMap((p) => [
    [`${p}/booking/bookings`, ["GET"], "history"],
    [`${p}/booking/bookings/:id`, ["GET"], "history"],
    [`${p}/booking/bookings/:id/cancel`, ["POST"], "change"],
    [`${p}/booking/bookings/:id/reschedule`, ["POST"], "change"],
    [`${p}/booking/bookings/:id/confirm`, ["POST"], "change"],
    [`${p}/booking/bookings/:id/payment`, ["POST"], "change"],
  ] as [string, string[], Purpose][]),
]

export default defineMiddlewares({
  routes: [
    // Payment providers (inside the payment module) need the application container; see lib/foulad/root-container.
    { matcher: "*", middlewares: [(req: any, _res: any, next: any) => { setRootContainer(req.scope); next() }] },
    { matcher: "/admin*", middlewares: [platformAdminGuard] },
    // Customer token refresh keeps auth_time and a phone step-up (ADR 0018); other tokens use Medusa's route.
    { matcher: "/auth/token/refresh", methods: ["POST"], middlewares: [customerTokenRefresh] },
    ...PHONE_GATED.map(([matcher, methods, purpose]) => ({ matcher, methods, middlewares: [customerAuth, phoneSessionGuard(purpose)] })) as any[],
    // Shopper phone SMS controls (ADR 0018): platform administrators only (platformAdminGuard above and the route's
    // own check), plus RBAC policies when the RBAC module is installed.
    { matcher: "/admin/sedra/shopper-phone", methods: ["GET"], middlewares: [authorize({ resource: "sedra_shopper_phone", operation: "read" })] },
    { matcher: "/admin/sedra/shopper-phone/*", methods: ["POST"], middlewares: [authorize({ resource: "sedra_shopper_phone", operation: "update" })] },
    // An accepted admin invitation always gets the invitation's email (ADR 0017).
    { matcher: "/admin/invites/accept", methods: ["POST"], middlewares: [adminInviteEmailGuard] },
    // Profile photos are sent as base64 JSON (at most 2 MB decoded); everything else keeps the default limit.
    { matcher: "/sedra/app/me/avatar", methods: ["POST"], bodyParser: { sizeLimit: "3mb" } },
    { matcher: "/foulad/app/me/avatar", methods: ["POST"], bodyParser: { sizeLimit: "3mb" } },
    { matcher: "/sedra/app/businesses/:tenant/media", methods: ["POST"], bodyParser: { sizeLimit: "7mb" } },
    // Single-use image upload links: raw bytes are streamed by the route (15 MB limit enforced there).
    { matcher: "/sedra/media/upload/:token", methods: ["PUT", "POST"], bodyParser: false },
    // Sedra customer accounts: the token is optional at the edge; each route decides (sign-in routes are public).
    { matcher: "/sedra/customer/*", middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })] },
    { matcher: "/foulad/customer/*", middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })] },
    { matcher: "/foulad/media/upload/:token", methods: ["PUT", "POST"], bodyParser: false },
    // Capability calls may carry a payment receipt (base64, at most 2 MB).
    { matcher: "/sedra/app/invoke/:capability", methods: ["POST"], bodyParser: { sizeLimit: "4mb" } },
    { matcher: "/foulad/app/invoke/:capability", methods: ["POST"], bodyParser: { sizeLimit: "4mb" } },
    { matcher: "/foulad/app/businesses/:tenant/media", methods: ["POST"], bodyParser: { sizeLimit: "7mb" } },
    { matcher: "/foulad/*", middlewares: [legacyPath] },
    { matcher: "/store/foulad/*", middlewares: [legacyPath] },
    { matcher: "/foulad/agent*", middlewares: [agentCors] },
    { matcher: "/sedra/agent*", middlewares: [agentCors] },
    { matcher: "/store/foulad/orders", methods: ["GET"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    { matcher: "/store/sedra/orders", methods: ["GET"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    { matcher: "/store/foulad/customers/link", methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    // Central customer account (self-service) and cross-domain sign-in handoff.
    ...["/store/foulad", "/store/sedra"].flatMap((p) => [
      { matcher: `${p}/account`, methods: ["GET"], middlewares: [authenticate("customer", ["session", "bearer"])] },
      { matcher: `${p}/account/data-export`, methods: ["GET"], middlewares: [authenticate("customer", ["session", "bearer"])] },
      { matcher: `${p}/account/delete-request`, methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"])] },
      { matcher: `${p}/auth/handoff`, methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    ] as any[]),
    { matcher: "/store/sedra/customers/link", methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"])] },
    // Booking: signed-in customers book as themselves; guests are allowed (token-based access).
    { matcher: "/store/foulad/booking*", middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })] },
    { matcher: "/store/sedra/booking*", middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })] },
    { matcher: "/store/carts/:id/promotions", methods: ["POST"], middlewares: [tenantPromotionGuard] },
    { matcher: "/store/carts/:id/complete", methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }), qaCustomerGuard, commercialCartGuard, deliveryAddressGuard, checkoutSignInGuard, deliveryOptionGuard] },
    { matcher: "/store/payment-collections/:id/payment-sessions", methods: ["POST"], middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }), qaCustomerGuard, commercialCartGuard, deliveryAddressGuard, checkoutSignInSessionGuard, deliveryOptionGuard] },
    { matcher: "/store/carts/:id/shipping-methods", methods: ["POST"], middlewares: [deliveryOptionGuard] },
    { matcher: "/store/foulad/carts/*", middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })] },
    { matcher: "/store/sedra/carts/*", middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })] },
  ],
})
