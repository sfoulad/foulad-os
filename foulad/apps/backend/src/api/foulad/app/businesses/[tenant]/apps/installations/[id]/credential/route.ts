import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { vendorScopeIn } from "../../../../../../../../../lib/foulad/authz"
import { FouladError } from "../../../../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../../../../lib/foulad/admin-audit"
import { issueAppCredential } from "../../../../../../../../../lib/foulad/app-store/installations"

/**
 * POST /sedra/app/businesses/:tenant/apps/installations/:id/credential
 * People only (owners), private apps only: issues (or rotates) the app's Sedra API key for this business and returns
 * the webhook signing secret. Shown in this response only; the business gives them to its own developer.
 * Public apps receive their credential through the developer's OAuth connection instead.
 */
export const POST = appRoute({ limit: 10 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  if (vendorScopeIn(ctx!.actor, t.id)) throw new FouladError("forbidden", "Marketplace vendor seats cannot manage apps")
  const r = await issueAppCredential(req.scope, ctx!.actor, t.id, req.params.id)
  await audit(req.scope, ctx!.actor, t.id, "apps.credential.issue", "sensitive", { installation_id: req.params.id }, { api_key_prefix: r.api_key_prefix ?? null, webhook_secret_issued: !!r.webhook_signing_secret })
  return r
})
