import { Modules } from "@medusajs/framework/utils"
import { phoneSessionCutoff } from "./step-up"
import { kvGet, kvSet } from "./onboarding/kv"
import { cartOfPaymentCollection } from "./onboarding/commercial-gate"

/**
 * A phone session on an account older than its sign-in (step-up.ts phoneSessionCutoff) must not send order or
 * payment mail to the account's pre-existing email (owner decision 2026-11-30): a recycled number would reach the
 * previous owner's address. Medusa copies the account email onto a cart when it is created by, or attached to, the
 * account. So:
 * - an email the phone session itself sends for a cart (POST /store/carts, POST /store/carts/:id) is remembered as
 *   supplied in this session (`markSessionEmail`);
 * - before a payment session starts and before completion (`phoneCheckoutEmailGuard`), a cart whose email is the
 *   account's and was not supplied in this session is cleared, and the request answers 400 checkout_email_required
 *   so the shopper enters an email. The order and the payment provider then only ever see that email.
 * Other sessions are not affected. The checkout sign-in policy (#73) is unchanged and runs on its own.
 */
type C = any
const TTL_S = 7 * 24 * 3600
const keyOf = (cartId: string) => `sedra:cart-session-email:${cartId}`
const norm = (e: unknown) => String(e ?? "").trim().toLowerCase()

async function gatedPhoneSession(req: any) {
  const ac = req.auth_context
  if (ac?.actor_type !== "customer" || !ac.actor_id) return null
  const v = await phoneSessionCutoff({ scope: req.scope, headers: req.headers, auth_context: ac, customerId: ac.actor_id })
  return v.phone && v.cutoff !== null ? ac.actor_id as string : null
}

/** POST /store/carts and POST /store/carts/:id: remembers an email the phone session supplied for the cart. */
export function markSessionEmail() {
  return async (req: any, res: any, next: any) => {
    try {
      const email = typeof req.body?.email === "string" ? norm(req.body.email) : ""
      if (!email || !(await gatedPhoneSession(req))) return next()
      if (req.params?.id) {
        await kvSet(req.scope, keyOf(req.params.id), email, TTL_S)
        return next()
      }
      // A new cart: its id is known from the response.
      const json = res.json.bind(res)
      res.json = (body: any) => {
        const id = body?.cart?.id
        const done = id ? kvSet(req.scope, keyOf(id), email, TTL_S).catch(() => undefined) : Promise.resolve()
        done.then(() => json(body))
        return res
      }
      next()
    } catch (e) {
      next(e)
    }
  }
}

/**
 * Completion (POST /store/carts/:id/complete) and payment sessions (POST /store/payment-collections/:id/payment-sessions):
 * a cart carrying the account's pre-existing email that this phone session did not supply is cleared and refused.
 */
export function phoneCheckoutEmailGuard(source: "cart" | "payment_collection") {
  return async (req: any, res: any, next: any) => {
    try {
      const customerId = await gatedPhoneSession(req)
      if (!customerId) return next()
      const cartId = source === "cart" ? req.params.id : await cartOfPaymentCollection(req.scope, req.params.id)
      if (!cartId) return next()
      const carts = req.scope.resolve(Modules.CART)
      const [cart] = await carts.listCarts({ id: cartId }, { take: 1, select: ["id", "email", "customer_id"] })
      if (!cart?.email) return next()
      const [cu] = await req.scope.resolve(Modules.CUSTOMER).listCustomers({ id: customerId }, { take: 1 })
      const accountEmail = norm(cu?.email)
      if (!accountEmail || norm(cart.email) !== accountEmail) return next()
      if ((await kvGet(req.scope, keyOf(cartId))) === accountEmail) return next() // typed in by this session
      await carts.updateCarts(cartId, { email: null })
      res.status(400).json({ type: "invalid_data", code: "checkout_email_required", message: "Enter the email address for this order.", reason: "checkout_email_required" })
    } catch (e) {
      next(e)
    }
  }
}
