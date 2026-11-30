import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { DEVICE_MODULE } from "../../modules/device"
import { tenantsOfCart } from "./onboarding/commercial-gate"
import { customerHasProvenEmail, customerProviders } from "./customer-auth"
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
 * 4. Owner decision (2026-11-30): the signed-in owner's account must have a proven email (an email-code method, or
 *    an authoritative Google or Apple email; customerHasProvenEmail). A password-only account is refused with
 *    "email_unverified" until the shopper verifies an email.
 */
export type SignInMethods = { email: boolean; apple: boolean; google: boolean; phone: boolean }

const settingsOf = (t: any) => (typeof t?.settings === "string" ? JSON.parse(t.settings) : t?.settings) ?? {}
/**
 * Whether a new shopper can satisfy a requirement: a sign-in method that proves an email (email code, Google,
 * Apple). Phone sign-in is listed in sign_in_methods but proves no email, so it does not count (decision 4).
 */
const anyMethod = (m: SignInMethods) => m.email || m.apple || m.google

export function platformDefaultRequiresSignIn(env: Record<string, string | undefined> = process.env) {
  return env.SEDRA_SIGN_IN_REQUIRED_DEFAULT === "1"
}

export function liveSignInMethods(): SignInMethods {
  const p = customerProviders()
  return { email: !!p.email, apple: !!p.apple, google: !!p.google, phone: !!p.phone }
}

/**
 * Email and password registration (Medusa emailpass, medusa-config.ts) is always open and is not a counted sign-in
 * method. Owner decision (2026-11-30): an unverified email-and-password account does NOT satisfy a business's
 * sign-in requirement until an email is proven (customerHasProvenEmail: an email-code method, or an authoritative
 * Google or Apple email). Registration still creates an account; the shopper then verifies by signing in with an
 * email code, Google or Apple. This flag only drives what Sedra SAYS
 * (`password_registration`, the registration note, the storefront's registration link), never what is enforced.
 */
export const PASSWORD_REGISTRATION_OPEN = true

type Bi = { en: string; ar: string }

/** Methods that can prove a shopper's email, as words (live methods only). */
function proofMethods(m: SignInMethods): { en: string[]; ar: string[] } {
  const en: string[] = [], ar: string[] = []
  if (m.email) { en.push("an email code"); ar.push("رمز يُرسل إلى بريدك") }
  if (m.google) { en.push("Google"); ar.push("Google") }
  if (m.apple) { en.push("Apple"); ar.push("Apple") }
  return { en, ar }
}
const orJoin = (xs: string[], or: string) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${or} ${xs[xs.length - 1]}`)

/**
 * All checkout-authentication wording, in one place. Clients show user_message from the API (the storefront's
 * sign_in_unavailable and email_unverified notices too).
 */
export const CHECKOUT_AUTH_COPY = {
  /** To merchants (app, assistants): sign-in required while no counted customer sign-in method is live. */
  merchant_unavailable: "Shoppers must sign in with a verified email to check out, and no sign-in method that verifies an email (email code, Google or Apple) is available right now, so checkout is refused.",
  /** Shown with a sign-in request while password registration is open: a new password account is not enough on its own. */
  registration_note: { en: "You can create an account with a password, but you need to verify its email before you order.", ar: "يمكنك إنشاء حساب بكلمة مرور، لكن يلزم تأكيد بريده الإلكتروني قبل الطلب." } as Bi,
  shopper: {
    sign_in_required: (_m: SignInMethods) => ({ message: "Please sign in to complete your order.", user_message: { en: "Sign in to place your order", ar: "سجّل الدخول لإتمام طلبك" } }),
    cart_not_signed_in: (_m: SignInMethods) => ({ message: "Sign in with the account this cart belongs to, then place your order.", user_message: { en: "Sign in with your account to place your order", ar: "سجّل الدخول بحسابك لإتمام طلبك" } }),
    sign_in_unavailable: (_m: SignInMethods) => {
      const user_message = { en: "This store requires a verified account to order, and account verification isn't available right now. Please contact the store.", ar: "يتطلب هذا المتجر حسابًا موثّقًا لإتمام الطلب، وتوثيق الحساب غير متاح حاليًا. يرجى التواصل مع المتجر." }
      return { message: user_message.en, user_message }
    },
    email_unverified: (m: SignInMethods) => {
      const p = proofMethods(m)
      const user_message = p.en.length
        ? { en: `Verify your email to place your order: sign in with ${orJoin(p.en, "or")}.`, ar: `أكّد بريدك الإلكتروني لإتمام طلبك: سجّل الدخول باستخدام ${orJoin(p.ar, "أو")}.` }
        : { en: "This store requires a verified email to order, and email verification isn't available right now. Please contact the store.", ar: "يتطلب هذا المتجر بريدًا إلكترونيًا مؤكدًا لإتمام الطلب، وتأكيد البريد غير متاح حاليًا. يرجى التواصل مع المتجر." }
      return { message: user_message.en, user_message }
    },
  },
}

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

export type SignInRefusalReason = "sign_in_required" | "cart_not_signed_in" | "sign_in_unavailable" | "email_unverified"

/** The account cart's owner has a proven email (owner decision 2026-11-30; customer-auth.ts customerHasProvenEmail). */
const ownerEmailProven = (c: any, cart: any) => customerHasProvenEmail(c, String(cart.customer_id))

/**
 * Whether this request may complete the cart: guests are allowed, or the cart belongs to the signed-in customer
 * account (a registered customer, not a guest record with the same email) whose email is proven. An authenticated
 * owner with a proven email satisfies the requirement; an owner whose email is not proven (a password-only account)
 * is refused with email_unverified; anyone else is refused (sign_in_unavailable while no sign-in method is live).
 */
export async function mayCompleteCart(c: any, cartId: string, policy: CheckoutPolicy, customerId: string | null): Promise<{ ok: true } | { ok: false; reason: SignInRefusalReason }> {
  if (!policy.sign_in_required) return { ok: true }
  if (!customerId) return { ok: false, reason: refusal(policy, "sign_in_required") }
  const cart = await cartOwner(c, cartId)
  if (!cart || cart.customer_id !== customerId || !cart.customer?.has_account) return { ok: false, reason: refusal(policy, "cart_not_signed_in") }
  if (!(await ownerEmailProven(c, cart))) return { ok: false, reason: "email_unverified" }
  return { ok: true }
}

/**
 * Cart-level rule for paths without a shopper request (payment webhooks completing the cart, server-side
 * completions): when sign-in is required, the cart must belong to a registered customer account with a proven
 * email (email_unverified otherwise). Device vending carts are exempt. The HTTP completion route also checks that the requester is
 * that customer (mayCompleteCart).
 */
export async function cartSignInCheck(c: any, cartId: string): Promise<{ ok: true; policy: CartCheckoutPolicy | null } | { ok: false; reason: SignInRefusalReason; policy: CartCheckoutPolicy }> {
  const policy = await checkoutPolicyOfCart(c, cartId)
  if (!policy || !policy.sign_in_required) return { ok: true, policy }
  const cart = await cartOwner(c, cartId)
  if (cart?.customer_id && cart.customer?.has_account && (await ownerEmailProven(c, cart))) return { ok: true, policy }
  if (await isDeviceVendCart(c, cartId)) return { ok: true, policy }
  if (cart?.customer_id && cart.customer?.has_account) return { ok: false, reason: "email_unverified", policy }
  return { ok: false, reason: refusal(policy, "sign_in_required"), policy }
}

/** Shown with a sign-in request while password registration is open and sign-in works (a password account must still verify). */
function registrationNote(policy: CheckoutPolicy, reason: SignInRefusalReason | null): Bi | null {
  return PASSWORD_REGISTRATION_OPEN && policy.sign_in_available && reason === "sign_in_required" ? { ...CHECKOUT_AUTH_COPY.registration_note } : null
}

/** Public, storefront-safe summary of a cart's checkout policy, for the requester (GET /store/sedra/carts/:id/checkout-policy). */
export async function cartCheckoutNotice(c: any, cartId: string, customerId: string | null) {
  const policy = await checkoutPolicyOfCart(c, cartId)
  const sign_in_methods = policy?.sign_in_methods ?? liveSignInMethods()
  if (!policy || !policy.sign_in_required) {
    return { sign_in_required: false, sign_in_available: anyMethod(sign_in_methods), verified_email_required: false, reason: null, businesses: [], sign_in_methods, password_registration: PASSWORD_REGISTRATION_OPEN, may_checkout: true, refusal_reason: null, user_message: null, registration_note: null }
  }
  const r = await mayCompleteCart(c, cartId, policy, customerId)
  const reason = !policy.sign_in_available ? "sign_in_unavailable" : policy.tenant_ids.length > 1 ? "marketplace_strictest" : "business_policy"
  return {
    sign_in_required: true,
    sign_in_available: policy.sign_in_available,
    verified_email_required: true,
    reason: reason as "business_policy" | "marketplace_strictest" | "sign_in_unavailable",
    businesses: policy.requiring.map(({ handle, name }) => ({ handle, name })),
    sign_in_methods,
    password_registration: PASSWORD_REGISTRATION_OPEN,
    may_checkout: r.ok,
    refusal_reason: r.ok ? null : r.reason,
    // What to tell this shopper (CHECKOUT_AUTH_COPY), so clients do not keep their own copy of the wording.
    user_message: r.ok ? null : { ...CHECKOUT_AUTH_COPY.shopper[r.reason](sign_in_methods).user_message },
    registration_note: registrationNote(policy, r.ok ? null : r.reason),
  }
}

/**
 * Refusal for the store routes: Medusa-style top-level fields plus Sedra's error envelope (sendError shape), with
 * user_message as { en, ar } like errors.ts USER_MESSAGE. Wording: CHECKOUT_AUTH_COPY.
 * - sign_in_required: 401 (not signed in; sign in and retry).
 * - cart_not_signed_in: 403 (signed in, but the cart is not this customer's account cart).
 * - sign_in_unavailable: 403 (no counted sign-in method is live; contact the store).
 * - email_unverified: 403 (the signed-in owner's email is not proven; verify it with an email code, Google or Apple).
 */
export function signInRefusal(reason: SignInRefusalReason, methods: SignInMethods, businesses?: { handle: string; name: string }[]) {
  const details = { reason, sign_in_methods: methods, password_registration: PASSWORD_REGISTRATION_OPEN, ...(businesses?.length ? { businesses } : {}) }
  const copy = CHECKOUT_AUTH_COPY.shopper[reason](methods)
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
export function signInRefusalMessage(reason: SignInRefusalReason, methods: SignInMethods = liveSignInMethods()) {
  return `${CHECKOUT_AUTH_COPY.shopper[reason](methods).message} Reason: ${reason}`
}
