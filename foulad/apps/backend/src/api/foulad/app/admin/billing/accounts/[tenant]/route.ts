import { z } from "zod"
import { appRoute } from "../../../../_route"
import { FouladError } from "../../../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../../../lib/foulad/pipeline"
import { audit } from "../../../../../../../lib/foulad/admin-audit"
import { updateAccount } from "../../../../../../../lib/foulad/billing"

const Body = z.object({
  plan_code: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
  cycle: z.enum(["monthly", "yearly"]).optional(),
  currency_code: z.string().regex(/^[a-z]{3}$/).optional(),
  status: z.enum(["trialing", "active", "past_due", "suspended", "cancelled", "complimentary"]).optional(),
  billing_email: z.string().email().nullable().optional(),
  trial_ends_at: z.iso.datetime().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
}).strict()

/** POST /sedra/app/admin/billing/accounts/:tenant — set plan, cycle, status, billing contact (platform admins). Audited. */
export const POST = appRoute({ superAdmin: true, limit: 30, body: Body }, async (req, b, ctx) => {
  const t = await resolveTenant(req.scope, req.params.tenant)
  if (!t) throw new FouladError("not_found", "Business not found")
  const account = await updateAccount(req.scope, t.id, b as any)
  await audit(req.scope, ctx!.actor, t.id, "admin.billing.account", "sensitive", b, { status: account.status })
  return { account }
})
