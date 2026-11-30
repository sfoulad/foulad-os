import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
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
 * Whether this request may complete the cart: guests are allowed, or the cart belongs to the signed-in customer
 * account (a registered customer, not a guest record with the same email).
 */
export async function mayCompleteCart(c: any, cartId: string, policy: CheckoutPolicy, customerId: string | null) {
  if (policy.guest_checkout) return { ok: true as const }
  if (!customerId) return { ok: false as const, reason: "sign_in_required" as const }
  const { data: [cart] } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "customer_id", "customer.has_account"], filters: { id: cartId } })
  if (!cart || cart.customer_id !== customerId || !cart.customer?.has_account) return { ok: false as const, reason: "cart_not_signed_in" as const }
  return { ok: true as const }
}
