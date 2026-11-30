import { z } from "zod"
import { appRoute } from "../../../_route"
import { recoverCustomerEmail } from "../../../../../../lib/foulad/account-recovery"

/**
 * POST /sedra/app/admin/customers/email-recovery { proof_code, reason } — step 2 of support-led email recovery
 * (ADR 0017). Platform administrators in a signed-in app session only: never API credentials or MCP (this is not a
 * capability). The proof code comes from the claimant's fresh proof; it cannot be skipped. Audited.
 */
export const POST = appRoute({ superAdmin: true, limit: 10, body: z.object({ proof_code: z.string().min(20).max(200), reason: z.string().trim().min(10).max(500) }).strict() }, async (req, b, ctx) =>
  recoverCustomerEmail(req.scope, ctx!.actor, b.proof_code, b.reason))
