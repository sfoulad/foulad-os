import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"
import { assertCartMayComplete } from "../../lib/foulad/address/checkout-guard"
import { cartSignInCheck } from "../../lib/foulad/checkout-policy"

/**
 * Enforces the commercial lock, the structured delivery address and the checkout sign-in policy inside cart completion itself, so payment
 * webhooks and server-side completions cannot bypass the HTTP middlewares. Runs before the order is created and
 * before payment authorization; a thrown error stops the workflow.
 */
completeCartWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  const id = (cart as any)?.id ?? (input as any).id
  await assertCartMayComplete(container, id)
  // Sign-in policy, cart-level: a business that requires sign-in only gets orders from registered customer accounts,
  // also when a payment webhook completes the cart (the HTTP route also checks the requester; see middlewares.ts).
  const r = await cartSignInCheck(container, id)
  if (!r.ok) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Please sign in to complete your order. Reason: sign_in_required")
})
