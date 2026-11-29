import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { verificationView } from "../../../../../../lib/foulad/onboarding/verification"

/** GET /sedra/app/admin/verifications/:tenant — full verification with evidence, documents and reviewer history (Platform Admin). */
export const GET = appRoute({ superAdmin: true }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return verificationView(req.scope, t.id, { forAdmin: true })
})
