import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { DEVICE_MODULE } from "../../modules/device"
import { tenantsOfCart } from "./onboarding/commercial-gate"
import { offeredSignInMethods } from "./customer-auth-status"
import { FouladError } from "./errors"

/**
 * Checkout authentication policy (ADR 0016): a Core rule, enforced for every channel on payment-session creation,
 * on cart completion (POST /store/carts/:id/complete) and on completion by a payment webhook. Browsing and carts
 * never need an account.
 *
 * 1. Guest checkout is the default for new businesses. A business may require customers to sign in
 *    (settings.checkout.guest_checkout=false); its explicit choice always wins. SEDRA_SIGN_IN_REQUIRED_DEFAULT=1
 *    switches the platform default for businesses that made no choice (unset: guest checkout).
 * 2. A merchant's requirement is never bypassed. While no customer sign-in method is live, a cart that needs
 *    sign-in is refused with reason "sign_in_unavailable" (a customer who is not signed in cannot satisfy the
 *    requirement), instead of being let through as a guest.
 * 3. A cart follows the strictest policy among the businesses in it (the storefront owner and, on a marketplace,
 *    every vendor with an item in it). GET /store/sedra/carts/:id/checkout-policy tells the storefront before it
 *    collects checkout details.
 */
export type SignInMethods = { email: boolean; apple: boolean; google: boolean; phone: boolean }

const settingsOf = (t: any) => (typeof t?.settings === "string" ? JSON.parse(t.settings) : t?.settings) ?? {}
const anyMethod = (m: SignInMethods) => m.email || m.apple || m.google || m.phone

export function platformDefaultRequiresSignIn(env: Record<string, string | undefined> = process.env) {
  return env.SEDRA_SIGN_IN_REQUIRED_DEFAULT === "1"
}

/**
 * Methods that count as "live" for a sign-in requirement: those Core offers to shoppers (customer-auth-status.ts
 * offeredSignInMethods), i.e. production-ready (configured, validated and switched on by the owner). In production
 * this is exactly productionSignInMethods(): phone with Firebase test numbers only does not count. A local
 * development or test process also counts test-only methods, so local checkout flows keep working.
 */
export function liveSignInMethods(env: Record<string, string | undefined> = process.env): SignInMethods {
  return offeredSignInMethods(env)
}

/**
 * Email and password registration (Medusa emailpass, medusa-config.ts) is always open and is not a counted sign-in
 * method: while no counted method is live, a shopper can still register with email and password, sign in, and
 * check out (an unverified email; ADR 0016). This flag only drives what Sedra SAYS (wording below, the
 * `password_registration` field, the storefront's registration link); it does not change what is enforced.
 */
export const PASSWORD_REGISTRATION_OPEN = true

/**
 * All checkout-authentication wording, in one place. Clients show user_message from the API (the storefront's
 * sign_in_unavailable notice too). The sign_in_unavailable texts mention email and password only while
 * PASSWORD_REGISTRATION_OPEN is true.
 *
 * The owner is still deciding whether unverified email and password accounts should satisfy a requirement. Today
 * they do: mayCompleteCart and cartSignInCheck accept any registered account (has_account). Turning the flag off
 * would NOT stop them; enforcing that needs a verified-email check in mayCompleteCart and cartSignInCheck (and the
 * flag and this copy updated to match).
 */
const SHOPPER_UNAVAILABLE = PASSWORD_REGISTRATION_OPEN
  ? { en: "This store requires an account to order. Create one with email and password, or contact the store.", ar: "يتطلب هذا المتجر حسابًا لإتمام الطلب. أنشئ حسابًا بالبريد الإلكتروني وكلمة المرور، أو تواصل مع المتجر." }
  : { en: "This store requires an account to order, and sign-in isn't available right now. Please contact the store.", ar: "يتطلب هذا المتجر حسابًا لإتمام الطلب، وتسجيل الدخول غير متاح حاليًا. يرجى التواصل مع المتجر." }

export const CHECKOUT_AUTH_COPY = {
  /** To merchants (app, assistants): sign-in required while no counted customer sign-in method is live. */
  merchant_unavailable: PASSWORD_REGISTRATION_OPEN
    ? "Shoppers must have an account to check out. Only email and password registration is available right now."
    : "Shoppers must have an account to check out, and no customer sign-in method is available right now, so checkout is refused.",
  shopper: {
    sign_in_required: { message: "Please sign in to complete your order.", user_message: { en: "Sign in to place your order", ar: "سجّل الدخول لإتمام طلبك" } },
    cart_not_signed_in: { message: "Sign in with the account this cart belongs to, then place your order.", user_message: { en: "Sign in with your account to place your order", ar: "سجّل الدخول بحسابك لإتمام طلبك" } },
    sign_in_unavailable: { message: SHOPPER_UNAVAILABLE.en, user_message: SHOPPER_UNAVAILABLE },
  },
} as const

/** @deprecated name kept for callers; see CHECKOUT_AUTH_COPY.merchant_unavailable. */
export const SIGN_IN_UNAVAILABLE_WARNING = CHECKOUT_AUTH_COPY.merchant_unavailable

/** Pure policy resolution (unit-tested). The merchant's requirement is reported and enforced as set, never dropped. */
export function resolveCheckoutPolicy(settings: any, methods: SignInMethods, requireByDefault: boolean) {
  const explicit = settings?.checkout?.guest_checkout
  const signInRequired = typeof explicit === "boolean" ? !explicit : requireByDefault
  const available = anyMethod(methods)
  return {
    guest_checkout: !signInRequired,
    sign_in_required: signInRequired,
    sign_in_available: available,
    source: typeof explicit === "boolean" ? ("business" as const) : ("platform_default" as const),
    business_setting: typeof explicit === "boolean" ? explicit : null,
    platform_default: requireByDefault ? ("sign_in_required" as const) : ("guest_allowed" as const),
    // Checkout is refused (not opened to guests) until a sign-in method is live.
    ...(signInRequired && !available ? { checkout_blocked_reason: "sign_in_unavailable" as const, warning: SIGN_IN_UNAVAILABLE_WARNING } : {}),
    sign_in_methods: methods,
  }
}

export type CheckoutPolicy = ReturnType<typeof resolveCheckoutPolicy>

export function checkoutPolicy(t: any, methods: SignInMethods = liveSignInMethods(), env: Record<string, string | undefined> = process.env): CheckoutPolicy {
  return resolveCheckoutPolicy(settingsOf(t), methods, platformDefaultRequiresSignIn(env))
}

/**
 * guest=false requires sign-in; true allows guests; null returns to the platform default. Only settings.checkout
 * .guest_checkout changes. Requiring sign-in while no customer sign-in method is live is the merchant's explicit
 * choice and is stored; the returned policy carries a warning that checkout is refused until a method is live.
 */
export async function setGuestCheckout(c: any, tenantId: string, guest: boolean | null, methods: SignInMethods = liveSignInMethods()) {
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

export type CartCheckoutPolicy = CheckoutPolicy & {
  /** Businesses in the cart (owner first). */
  tenant_ids: string[]
  /** Businesses in the cart that require sign-in (public fields only). */
  requiring: { id: string; handle: string; name: string }[]
}

/**
 * The policy that governs a cart: the strictest of the businesses in it, that is the business that owns the cart's
 * sales channel and, for a marketplace cart, every vendor with an item in it (same set as the commercial lock).
 * Strict: a failed marketplace listings lookup is retried once, then fails closed (503 unavailable) instead of
 * dropping a vendor. This applies to every marketplace cart, also one where every business allows guests.
 * null when the cart belongs to no business (no-op).
 */
/** Strict business list of a cart, with one retry of a failed (503 unavailable) marketplace listings read. */
async function cartTenantsWithRetry(c: any, cartId: string): Promise<string[]> {
  try {
    return await tenantsOfCart(c, cartId, { strict: true })
  } catch (e: any) {
    if (e?.code !== "unavailable") throw e
    return await tenantsOfCart(c, cartId, { strict: true })
  }
}

export async function checkoutPolicyOfCart(c: any, cartId: string, methods: SignInMethods = liveSignInMethods()): Promise<CartCheckoutPolicy | null> {
  const ids = await cartTenantsWithRetry(c, cartId)
  if (!ids.length) return null
  const tenants = c.resolve(TENANT_MODULE)
  let chosen: CheckoutPolicy | null = null
  const requiring: CartCheckoutPolicy["requiring"] = []
  for (const id of ids) {
    const t = await tenants.retrieveTenant(id)
    const p = checkoutPolicy(t, methods)
    if (p.sign_in_required) requiring.push({ id: t.id ?? id, handle: t.handle, name: t.name })
    if (!chosen || (p.sign_in_required && !chosen.sign_in_required)) chosen = p
  }
  return { ...(chosen as CheckoutPolicy), tenant_ids: ids, requiring }
}

const cartOwner = async (c: any, cartId: string) =>
  (await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "customer_id", "customer.has_account"], filters: { id: cartId } })).data[0]

/**
 * In-person vending carts are created and completed by Core for a device (no shopper session); see devices.ts.
 * Only a server-stored vend transaction for this exact cart counts; cart metadata (client-writable) never does.
 */
async function isDeviceVendCart(c: any, cartId: string) {
  const [vend] = await c.resolve(DEVICE_MODULE).listVendTransactions({ cart_id: cartId }, { take: 1, select: ["id", "cart_id"] })
  return !!vend && vend.cart_id === cartId
}

/** Why a cart that needs sign-in is refused: no method live → sign_in_unavailable, else the given reason. */
const refusal = <R extends string>(policy: CheckoutPolicy, reason: R) => (policy.sign_in_available ? reason : ("sign_in_unavailable" as const))

export type SignInRefusalReason = "sign_in_required" | "cart_not_signed_in" | "sign_in_unavailable"

/**
 * Whether this request may complete the cart: guests are allowed, or the cart belongs to the signed-in customer
 * account (a registered customer, not a guest record with the same email). An authenticated owner satisfies the
 * requirement; anyone else is refused (sign_in_unavailable while no sign-in method is live).
 */
export async function mayCompleteCart(c: any, cartId: string, policy: CheckoutPolicy, customerId: string | null): Promise<{ ok: true } | { ok: false; reason: SignInRefusalReason }> {
  if (!policy.sign_in_required) return { ok: true }
  if (!customerId) return { ok: false, reason: refusal(policy, "sign_in_required") }
  const cart = await cartOwner(c, cartId)
  if (!cart || cart.customer_id !== customerId || !cart.customer?.has_account) return { ok: false, reason: refusal(policy, "cart_not_signed_in") }
  return { ok: true }
}

/**
 * Cart-level rule for paths without a shopper request (payment webhooks completing the cart, server-side
 * completions) and for payment-session creation: when sign-in is required, the cart must belong to a registered
 * customer account. Device vending carts are exempt. The HTTP completion route also checks that the requester is
 * that customer (mayCompleteCart).
 */
export async function cartSignInCheck(c: any, cartId: string): Promise<{ ok: true; policy: CartCheckoutPolicy | null } | { ok: false; reason: SignInRefusalReason; policy: CartCheckoutPolicy }> {
  const policy = await checkoutPolicyOfCart(c, cartId)
  if (!policy || !policy.sign_in_required) return { ok: true, policy }
  const cart = await cartOwner(c, cartId)
  if (cart?.customer_id && cart.customer?.has_account) return { ok: true, policy }
  if (await isDeviceVendCart(c, cartId)) return { ok: true, policy }
  return { ok: false, reason: refusal(policy, "sign_in_required"), policy }
}

/** Public, storefront-safe summary of a cart's checkout policy, for the requester (GET /store/sedra/carts/:id/checkout-policy). */
export async function cartCheckoutNotice(c: any, cartId: string, customerId: string | null) {
  const policy = await checkoutPolicyOfCart(c, cartId)
  const sign_in_methods = policy?.sign_in_methods ?? liveSignInMethods()
  if (!policy || !policy.sign_in_required) {
    return { sign_in_required: false, sign_in_available: anyMethod(sign_in_methods), reason: null, businesses: [], sign_in_methods, password_registration: PASSWORD_REGISTRATION_OPEN, may_checkout: true, refusal_reason: null, user_message: null }
  }
  const r = await mayCompleteCart(c, cartId, policy, customerId)
  const reason = !policy.sign_in_available ? "sign_in_unavailable" : policy.tenant_ids.length > 1 ? "marketplace_strictest" : "business_policy"
  return {
    sign_in_required: true,
    sign_in_available: policy.sign_in_available,
    reason: reason as "business_policy" | "marketplace_strictest" | "sign_in_unavailable",
    businesses: policy.requiring.map(({ handle, name }) => ({ handle, name })),
    sign_in_methods,
    password_registration: PASSWORD_REGISTRATION_OPEN,
    may_checkout: r.ok,
    refusal_reason: r.ok ? null : r.reason,
    // What to tell this shopper (CHECKOUT_AUTH_COPY), so clients do not keep their own copy of the wording.
    user_message: r.ok ? null : { ...CHECKOUT_AUTH_COPY.shopper[r.reason].user_message },
  }
}

/**
 * Refusal for the store routes: Medusa-style top-level fields plus Sedra's error envelope (sendError shape), with
 * user_message as { en, ar } like errors.ts USER_MESSAGE. Wording: CHECKOUT_AUTH_COPY.
 * - sign_in_required: 401 (not signed in; sign in and retry).
 * - cart_not_signed_in: 403 (signed in, but the cart is not this customer's account cart).
 * - sign_in_unavailable: 403 (no counted sign-in method is live; register with email and password or contact the store).
 */
export function signInRefusal(reason: SignInRefusalReason, methods: SignInMethods, businesses?: { handle: string; name: string }[]) {
  const details = { reason, sign_in_methods: methods, password_registration: PASSWORD_REGISTRATION_OPEN, ...(businesses?.length ? { businesses } : {}) }
  const copy = CHECKOUT_AUTH_COPY.shopper[reason]
  const unauth = reason === "sign_in_required"
  const error = new FouladError(unauth ? "unauthenticated" : "forbidden", copy.message, details).toJSON()
  return {
    status: unauth ? 401 : 403,
    body: { ok: false, status: "error", type: unauth ? "unauthorized" : "not_allowed", code: "sign_in_required", message: copy.message, error: { ...error, user_message: { ...copy.user_message } } },
  }
}

/** @deprecated use signInRefusal (status + body). Kept for callers of the 401 body. */
export function signInRequiredBody(reason: SignInRefusalReason, methods: SignInMethods) {
  return signInRefusal(reason, methods).body
}

/** Message for the completion hook (MedusaError, no HTTP response): the reason is machine-readable at the end. */
export function signInRefusalMessage(reason: SignInRefusalReason) {
  return `${CHECKOUT_AUTH_COPY.shopper[reason].message} Reason: ${reason}`
}
