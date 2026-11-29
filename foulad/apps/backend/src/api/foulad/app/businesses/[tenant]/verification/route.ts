import { z } from "zod"
import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { AUTHORITY_ROLES, updateDetails, verificationView } from "../../../../../../lib/foulad/onboarding/verification"

/** GET /sedra/app/businesses/:tenant/verification — status, checks, dynamic document requirements, history, commercial state. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  return verificationView(req.scope, t.id)
})

/** POST /sedra/app/businesses/:tenant/verification — licence details, role and declaration (owner, in the app). */
export const POST = appRoute({
  limit: 30,
  body: z.object({
    country: z.string().regex(/^[a-z]{2}$/).optional(),
    licence_type: z.string().max(40).optional(),
    registration_number: z.string().max(30).optional(),
    branch_number: z.string().max(4).nullable().optional(),
    legal_name_en: z.string().max(200).nullable().optional(),
    legal_name_ar: z.string().max(200).nullable().optional(),
    authority_role: z.enum(AUTHORITY_ROLES).optional(),
    accept_declaration: z.literal(true).optional().describe("I am authorized to represent this business and the information is accurate"),
  }).strict(),
}, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  return updateDetails(req.scope, ctx!.actor, t.id, b as any)
})
