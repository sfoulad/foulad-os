import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { assertCartMayComplete } from "../../lib/foulad/address/checkout-guard"

/**
 * Enforces the commercial lock and the structured delivery address inside cart completion itself, so payment
 * webhooks and server-side completions cannot bypass the HTTP middlewares. Runs before the order is created and
 * before payment authorization; a thrown error stops the workflow.
 */
completeCartWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  await assertCartMayComplete(container, (cart as any)?.id ?? (input as any).id)
})
