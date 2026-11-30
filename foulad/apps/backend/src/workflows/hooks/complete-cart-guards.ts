import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { assertCartMayComplete } from "../../lib/foulad/address/checkout-guard"
import { cartSignInCheck, signInRefusalMessage } from "../../lib/foulad/checkout-policy"

/** The cart already became an order (webhook redelivery, retry): completion returns that order, nothing new is placed. */
async function alreadyCompleted(container: any, id: string) {
  // The order link alone decides: it is the record that an order exists for this cart (completed_at is not used).
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: id } })
  return !!(data as any[])[0]?.order_id
}

/**
 * Enforces the commercial lock, the structured delivery address and the checkout authentication policy inside cart
 * completion itself, so payment webhooks and server-side completions cannot bypass the HTTP middlewares. Runs before
 * the order is created and before payment authorization; a thrown error stops the workflow (and its compensation
 * reverts a payment that was already captured, see ADR 0012).
 */
export async function validateCartCompletion({ input, cart }: { input: any; cart: any }, { container }: { container: any }) {
  const id = cart?.id ?? input.id
  await assertCartMayComplete(container, id)
  // Checkout authentication policy, cart-level: a cart that needs sign-in (strictest business in it) only becomes an
  // order for a registered customer account, also when a payment webhook completes it. The HTTP route also checks
  // the requester (lib/foulad/checkout-sign-in-guards.ts). Not re-checked for a cart that already has its order.
  if (await alreadyCompleted(container, id)) return
  const r = await cartSignInCheck(container, id)
  if (!r.ok) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, signInRefusalMessage(r.reason))
}

completeCartWorkflow.hooks.validate(validateCartCompletion)
