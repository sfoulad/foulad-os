import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { customerProviders } from "./customer-auth"

/**
 * Checkout sign-in policy (Core rule, enforced on cart completion, not only in storefronts).
 *
 * Direction: customers sign in to complete checkout; guest checkout is a merchant option, off by default.
 * Safety switch: until reliable customer sign-in is live and tested on production, the platform default stays
 * "guest allowed". SEDRA_SIGN_IN_REQUIRED_DEFAULT=1 turns the new default on platform-wide; a business's own
 * explicit choice (settings.checkout.guest_checkout) always wins. Browsing and carts never need an account.
 */
const settingsOf = (t: any) => (typeof t?.settings === "string" ? JSON.parse(t.settings) : t?.settings) ?? {}

export function checkoutPolicy(t: any) {
  const explicit = settingsOf(t).checkout?.guest_checkout
  const platformDefaultRequiresSignIn = process.env.SEDRA_SIGN_IN_REQUIRED_DEFAULT === "1"
  const guest = typeof explicit === "boolean" ? explicit : !platformDefaultRequiresSignIn
  const p = customerProviders()
  return {
    guest_checkout: guest,
    sign_in_required: !guest,
    source: typeof explicit === "boolean" ? "business" : "platform_default",
    platform_default: platformDefaultRequiresSignIn ? "sign_in_required" : "guest_allowed_until_sign_in_is_live",
    sign_in_methods: { email: !!p.email, apple: !!p.apple, google: !!p.google, phone: !!p.phone },
  }
}

export async function setGuestCheckout(c: any, tenantId: string, guest: boolean | null) {
  const tenants = c.resolve(TENANT_MODULE)
  const t = await tenants.retrieveTenant(tenantId)
  const s = settingsOf(t)
  const checkout = { ...(s.checkout ?? {}) }
  if (guest === null) delete checkout.guest_checkout
  else checkout.guest_checkout = guest
  const settings = { ...s, checkout }
  await tenants.updateTenants({ id: tenantId, settings })
  return checkoutPolicy({ ...t, settings })
}

/** True when the cart may be completed by this request (guest allowed, or the cart belongs to the signed-in account). */
export async function mayCompleteCart(c: any, cartId: string, tenant: any, actorId: string | null) {
  const policy = checkoutPolicy(tenant)
  if (policy.guest_checkout) return { ok: true as const, policy }
  if (!actorId) return { ok: false as const, policy, reason: "sign_in_required" }
  const { data: [cart] } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "customer_id", "customer.has_account"], filters: { id: cartId } })
  if (!cart || cart.customer_id !== actorId || !cart.customer?.has_account) return { ok: false as const, policy, reason: "cart_not_signed_in" }
  return { ok: true as const, policy }
}
