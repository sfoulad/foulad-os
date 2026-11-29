import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { submitVerification } from "../../../../../../../lib/foulad/onboarding/verification"

/**
 * POST /sedra/app/businesses/:tenant/verification/submit — submit or resubmit (after "info_required"). Approved
 * automatically only when every check passes; otherwise queued for free manual review. reason codes:
 * verification_incomplete (blocking_checks, missing_documents), not_editable, owner_only.
 */
export const POST = appRoute({ limit: 10 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  return submitVerification(req.scope, ctx!.actor, t.id)
})
