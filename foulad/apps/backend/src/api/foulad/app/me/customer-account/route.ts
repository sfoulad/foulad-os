import { z } from "zod"
import { appRoute } from "../../_route"
import { customerLinkOf, linkCustomerAccount } from "../../../../../lib/foulad/onboarding/provisioning"

/** GET /sedra/app/me/customer-account — the Sedra shopping account linked to this merchant account, if any. */
export const GET = appRoute({}, async (req, _b, ctx) => customerLinkOf(req.scope, ctx!.actor.id))

/**
 * POST /sedra/app/me/customer-account — link my existing Sedra shopping account (proved by its signed-in customer
 * token) to this merchant account, so one person keeps one identity. reason codes: invalid_customer_token,
 * customer_already_linked, account_already_linked.
 */
export const POST = appRoute({ limit: 10, body: z.object({ customer_token: z.string().min(20).max(4096) }).strict() }, async (req, b, ctx) =>
  linkCustomerAccount(req.scope, ctx!.actor.id, b.customer_token)
)
