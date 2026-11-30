/**
 * Checkout authentication notice (pure, unit-tested). Core decides the policy for the cart (the strictest business
 * in it) and enforces it on payment and completion; the storefront explains it BEFORE collecting contact and
 * address details, in English and Arabic, from GET /store/sedra/carts/:id/checkout-policy.
 */
export type CartCheckoutPolicy = {
  sign_in_required: boolean
  sign_in_available: boolean
  reason: null | "business_policy" | "marketplace_strictest" | "sign_in_unavailable"
  businesses: { handle: string; name: string }[]
  /** Email and password registration is open (it can satisfy a requirement while no other sign-in method is live). */
  password_registration?: boolean
  may_checkout: boolean
  refusal_reason: null | "sign_in_required" | "cart_not_signed_in" | "sign_in_unavailable"
  /** Core's wording for this shopper (single source of the copy). */
  user_message?: { en: string; ar: string } | null
}

export type CheckoutNotice = {
  /** true: do not show the checkout forms (details cannot lead to an order). */
  block: boolean
  /** true: offer the sign-in link. */
  signIn: boolean
  /** true: offer the email and password registration link (/account/register). */
  register: boolean
  /** true: guests may check out (show "or continue as a guest"). */
  guestAllowed: boolean
  message: string | null
}

const names = (p: CartCheckoutPolicy) => p.businesses.map((b) => b.name).filter(Boolean).join(", ")

export function checkoutNotice(p: CartCheckoutPolicy | null, locale: "en" | "ar" | string, loggedIn: boolean): CheckoutNotice {
  const ar = locale === "ar"
  if (!p || !p.sign_in_required) return { block: false, signIn: !loggedIn, register: false, guestAllowed: true, message: null }
  if (p.may_checkout) return { block: false, signIn: false, register: false, guestAllowed: false, message: null }
  if (p.reason === "sign_in_unavailable" || !p.sign_in_available) {
    // Wording comes from Core (CHECKOUT_AUTH_COPY); the fallback only covers an older API.
    const fromCore = p.user_message ? (ar ? p.user_message.ar : p.user_message.en) : null
    return {
      block: true, signIn: false, register: !!p.password_registration && !loggedIn, guestAllowed: false,
      message: fromCore ?? (ar ? "يتطلب هذا المتجر حسابًا لإتمام الطلب." : "This store requires an account to order."),
    }
  }
  if (p.refusal_reason === "cart_not_signed_in" && loggedIn) {
    return { block: true, signIn: true, register: false, guestAllowed: false, message: ar ? "هذه السلة ليست مرتبطة بحسابك. سجّل الدخول بالحساب الصحيح لإتمام الطلب." : "This cart is not linked to your account. Sign in with the right account to place your order." }
  }
  if (p.reason === "marketplace_strictest") {
    const n = names(p)
    return {
      block: true, signIn: true, register: false, guestAllowed: false,
      message: ar
        ? `يتطلب بائع واحد أو أكثر في سلتك${n ? ` (${n})` : ""} حسابًا لإتمام الطلب، لذا يلزم تسجيل الدخول لهذه السلة كاملة.`
        : `One or more sellers in your cart${n ? ` (${n})` : ""} require an account to order, so this whole cart needs you to sign in.`,
    }
  }
  return { block: true, signIn: true, register: false, guestAllowed: false, message: ar ? "يتطلب هذا المتجر تسجيل الدخول لإتمام الطلب." : "This store requires you to sign in to place an order." }
}
