import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "./http"
import { cartOfPaymentCollection } from "./onboarding/commercial-gate"
import { checkoutPolicyOfCart, mayCompleteCart, signInRefusal } from "./checkout-policy"

/** The signed-in customer making the request (Medusa customer auth), or null. */
const requester = (req: MedusaRequest) => {
  const auth = (req as any).auth_context
  return auth?.actor_type === "customer" && auth.actor_id ? String(auth.actor_id) : null
}

/**
 * Store-route guards for the checkout authentication policy (checkout-policy.ts, ADR 0012), registered in
 * api/middlewares.ts. The completion hook (workflows/hooks/complete-cart-guards.ts) applies the cart-level rule to
 * webhook and server-side completions.
 */

/** POST /store/carts/:id/complete: only the signed-in owner of an account cart, when any business in the cart requires sign-in. */
export async function checkoutSignInGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const policy = await checkoutPolicyOfCart(req.scope, req.params.id)
    if (!policy || !policy.sign_in_required) return next()
    const r = await mayCompleteCart(req.scope, req.params.id, policy, requester(req))
    if (r.ok) return next()
    const x = signInRefusal(r.reason, policy.sign_in_methods, policy.requiring.map(({ handle, name }) => ({ handle, name })))
    return res.status(x.status).json(x.body)
  } catch (e) {
    sendError(res, e)
  }
}

/**
 * POST /store/payment-collections/:id/payment-sessions: the same rule as completion, before a payment session
 * starts, so a hosted-redirect gateway never takes money for a cart that completion would refuse, and nobody but
 * the signed-in owner of the account cart can start a session on it (api/middlewares.ts authenticates the
 * customer on this route, unauthenticated requests allowed). Device vending carts never come through this route
 * (Core creates their sessions directly; lib/foulad/devices.ts).
 */
export async function checkoutSignInSessionGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const cartId = await cartOfPaymentCollection(req.scope, req.params.id)
    if (!cartId) return next()
    const policy = await checkoutPolicyOfCart(req.scope, cartId)
    if (!policy || !policy.sign_in_required) return next()
    const r = await mayCompleteCart(req.scope, cartId, policy, requester(req))
    if (r.ok) return next()
    const x = signInRefusal(r.reason, policy.sign_in_methods, policy.requiring.map(({ handle, name }) => ({ handle, name })))
    return res.status(x.status).json(x.body)
  } catch (e) {
    sendError(res, e)
  }
}
