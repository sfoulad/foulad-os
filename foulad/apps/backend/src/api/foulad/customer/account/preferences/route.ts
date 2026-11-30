import { z } from "zod"
import { requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET/POST /sedra/customer/account/preferences — marketing consent per business, given or withdrawn by you. Transactional messages are separate. */
export const GET = route({}, async (req, _b, id) => {
  // Phone session (ADR 0018): an earlier owner's business relationships are not listed.
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const p: any = await A.getPreferences(req.scope, id!)
  return since === null ? p : { ...p, businesses: [], restricted: true, prompts: ["add_email"] }
})
export const POST = route({ limit: 30, body: z.object({ tenant_id: z.string().max(64), marketing_consent: z.boolean(), channels: z.record(z.string().max(20), z.boolean()).optional() }).strict() }, async (req, b, id) => { await requireSecondFactorFor(req as any, id!, "change"); return A.setMarketingConsent(req.scope, id!, b.tenant_id, b.marketing_consent, b.channels) })
