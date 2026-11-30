import { z } from "zod"
import { appRoute } from "../../_route"
import { qaReviewer, qaCleanup } from "../../../../../lib/foulad/onboarding/qa"

/** POST /sedra/app/qa/cleanup { dry_run?, tenant_ids?, emails?, revoke_invitations? } — suspend QA businesses created by test identities (optionally only the listed ones); revoke unused QA invitations only when asked (all, or only those of the listed QA identities). */
export const POST = appRoute({ limit: 5, body: z.object({ dry_run: z.boolean().optional(), revoke_invitations: z.boolean().optional(), tenant_ids: z.array(z.string().max(64)).max(50).optional(), emails: z.array(z.string().regex(/^qa-sedra-[a-z0-9-]{1,60}@example\.com$/)).max(20).optional() }).strict() }, async (req, b, ctx) => {
  const reviewer = await qaReviewer(req.scope, ctx!.actor)
  return qaCleanup(req.scope, reviewer, b)
})
