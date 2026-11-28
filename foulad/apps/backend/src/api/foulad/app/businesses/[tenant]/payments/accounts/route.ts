import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../../lib/foulad/admin-audit"
import { createAccount, listAccounts } from "../../../../../../../lib/foulad/merchant-payments"

/** GET …/payments/accounts — this business's payment gateway accounts; secrets are never returned (managers). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return { accounts: await listAccounts(req.scope, t.id) }
})

const Body = z.object({
  provider: z.string().min(2).max(40),
  mode: z.enum(["sandbox", "live"]).default("sandbox"),
  display_name: z.string().min(1).max(80).optional(),
  config: z.record(z.string(), z.string().max(512).nullable()).default({}),
}).strict()

/** POST …/payments/accounts { provider, mode, display_name?, config } — connect a gateway account (owner). Secrets are encrypted and write-only. Audited without values. */
export const POST = appRoute({ limit: 20, body: Body }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const account = await createAccount(req.scope, t.id, `${ctx!.actor.type}:${ctx!.actor.id}`, b as any)
  await audit(req.scope, ctx!.actor, t.id, "payments.accounts.create", "sensitive", { provider: b.provider, mode: b.mode, fields: Object.keys(b.config) }, { account_id: account.id, status: account.status })
  return { account }
})
