import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { DEVICE_MODULE } from "../../modules/device"
import { tenantsOfCart } from "./onboarding/commercial-gate"
import { customerProviders } from "./customer-auth"
import { FouladError } from "./errors"

/**
 * Checkout sign-in policy: a Core rule, enforced on cart completion (POST /store/carts/:id/complete) for every
 * channel, not only in storefronts. Browsing and carts never need an account.
 *
 * - A business may require customers to sign in before placing an order (settings.checkout.guest_checkout=false).
 * - Platform default: guest checkout allowed. SEDRA_SIGN_IN_REQUIRED_DEFAULT=1 switches the platform default to
 *   "sign in required" for businesses that made no choice. Off unless the owner turns it on.
 * - Fail-safe: when no customer sign-in method is live, sign-in cannot be required (customers could not order at
 *   all). The setting is refused, and an existing "required" choice is reported as not enforced.
 */
export type SignInMethods = { email: boolean; apple: boolean; google: boolean; phone: boolean }

const settingsOf = (t: any) => (typeof t?.settings === "string" ? JSON.parse(t.settings) : t?.settings) ?? {}
const anyMethod = (m: SignInMethods) => m.email || m.apple || m.google || m.phone

export function platformDefaultRequiresSignIn(env: Record<string, string | undefined> = process.env) {
  return env.SEDRA_SIGN_IN_REQUIRED_DEFAULT === "1"
}

export function liveSignInMethods(): SignInMethods {
  const p = customerProviders()
  return { email: !!p.email, apple: !!p.apple, google: !!p.google, phone: !!p.phone }
}

/** Pure policy resolution (unit-tested). */
export function resolveCheckoutPolicy(settings: any, methods: SignInMethods, requireByDefault: boolean) {
  const explicit = settings?.checkout?.guest_checkout
  const wanted = typeof explicit === "boolean" ? !explicit : requireByDefault
  const enforceable = anyMethod(methods)
  const signInRequired = wanted && enforceable
  return {
    guest_checkout: !signInRequired,
    sign_in_required: signInRequired,
    source: typeof explicit === "boolean" ? ("business" as const) : ("platform_default" as const),
    business_setting: typeof explicit === "boolean" ? explicit : null,
    platform_default: requireByDefault ? ("sign_in_required" as const) : ("guest_allowed" as const),
    ...(wanted && !enforceable ? { not_enforced_reason: "no_sign_in_method_live" as const } : {}),
    sign_in_methods: methods,
  }
}

export type CheckoutPolicy = ReturnType<typeof resolveCheckoutPolicy>

export function checkoutPolicy(t: any, methods: SignInMethods = liveSignInMethods(), env: Record<string, string | undefined> = process.env): CheckoutPolicy {
  return resolveCheckoutPolicy(settingsOf(t), methods, platformDefaultRequiresSignIn(env))
}

/** guest=false requires sign-in; true allows guests; null returns to the platform default. */
export async function setGuestCheckout(c: any, tenantId: string, guest: boolean | null, methods: SignInMethods = liveSignInMethods()) {
  if (guest === false && !anyMethod(methods)) {
    throw new FouladError("invalid_input", "Customers cannot sign in yet, so sign-in cannot be required at checkout.", { reason: "no_sign_in_method_live" })
  }
  const tenants = c.resolve(TENANT_MODULE)
  const t = await tenants.retrieveTenant(tenantId)
  const s = settingsOf(t)
  const checkout = { ...(s.checkout ?? {}) }
  if (guest === null) delete checkout.guest_checkout
  else checkout.guest_checkout = guest
  const settings = { ...s, checkout }
  await tenants.updateTenants({ id: tenantId, settings })
  return checkoutPolicy({ ...t, settings }, methods)
}

/**
 * The policy that governs a cart: the strictest of the businesses in it, that is the business that owns the cart's
 * sales channel and, for a marketplace cart, every vendor with an item in it (same set as the commercial lock).
 * null when the cart belongs to no business (no-op).
 */
export async function checkoutPolicyOfCart(c: any, cartId: string, methods: SignInMethods = liveSignInMethods()): Promise<CheckoutPolicy | null> {
  const ids = await tenantsOfCart(c, cartId)
  if (!ids.length) return null
  const tenants = c.resolve(TENANT_MODULE)
  let chosen: CheckoutPolicy | null = null
  for (const id of ids) {
    const p = checkoutPolicy(await tenants.retrieveTenant(id), methods)
    if (!chosen || (p.sign_in_required && !chosen.sign_in_required)) chosen = p
  }
  return chosen
}

const cartOwner = async (c: any, cartId: string) =>
  (await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "customer_id", "customer.has_account"], filters: { id: cartId } })).data[0]

/** In-person vending carts are created and completed by Core for a device (no shopper session); see devices.ts. */
async function isDeviceVendCart(c: any, cartId: string) {
  const [vend] = await c.resolve(DEVICE_MODULE).listVendTransactions({ cart_id: cartId }, { take: 1, select: ["id"] })
  return !!vend
}

/**
 * Whether this request may complete the cart: guests are allowed, or the cart belongs to the signed-in customer
 * account (a registered customer, not a guest record with the same email).
 */
export async function mayCompleteCart(c: any, cartId: string, policy: CheckoutPolicy, customerId: string | null) {
  if (policy.guest_checkout) return { ok: true as const }
  if (!customerId) return { ok: false as const, reason: "sign_in_required" as const }
  const cart = await cartOwner(c, cartId)
  if (!cart || cart.customer_id !== customerId || !cart.customer?.has_account) return { ok: false as const, reason: "cart_not_signed_in" as const }
  return { ok: true as const }
}

/**
 * Cart-level rule for paths without a shopper request (payment webhooks completing the cart, server-side
 * completions) and for payment-session creation: when sign-in is required, the cart must belong to a registered
 * customer account. Device vending carts are exempt. The HTTP completion route also checks that the requester is
 * that customer (mayCompleteCart).
 */
export async function cartSignInCheck(c: any, cartId: string) {
  const policy = await checkoutPolicyOfCart(c, cartId)
  if (!policy || policy.guest_checkout) return { ok: true as const, policy }
  const cart = await cartOwner(c, cartId)
  if (cart?.customer_id && cart.customer?.has_account) return { ok: true as const, policy }
  if (await isDeviceVendCart(c, cartId)) return { ok: true as const, policy }
  return { ok: false as const, reason: "sign_in_required" as const, policy }
}

/** 401 body for the store routes: Medusa-style top-level fields plus Sedra's error envelope (sendError shape). */
export function signInRequiredBody(reason: string, methods: SignInMethods) {
  const message = "Please sign in to complete your order."
  const error = new FouladError("unauthenticated", message, { reason, sign_in_methods: methods }).toJSON()
  return { ok: false, status: "error", type: "unauthorized", code: "sign_in_required", message, error: { ...error, user_message: { en: "Sign in to place your order", ar: "سجّل الدخول لإتمام طلبك" } } }
}
