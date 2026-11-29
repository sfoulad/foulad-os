import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { uploadDocument } from "../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/businesses/:tenant/verification/documents — upload a private supporting document (owner; PDF/JPEG/PNG, 5 MB). */
export const POST = appRoute({
  limit: 20,
  body: z.object({ requirement_key: z.string().max(40), data_base64: z.string().max(7_200_000), filename: z.string().max(120).optional() }).strict(),
}, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  return uploadDocument(req.scope, ctx!.actor, t.id, b)
})
