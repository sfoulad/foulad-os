import { z } from "zod"
import { appRoute } from "../../../../_route"
import { qaReviewer, qaTenant } from "../../../../../../../lib/foulad/onboarding/qa"
import { adminDecide } from "../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/qa/verifications/:tenant/decide — same body as the Platform Admin decision; TEST businesses only. */
export const POST = appRoute({
  limit: 30,
  body: z.object({
    decision: z.enum(["start_review", "approve", "reject", "request_info", "suspend", "revoke", "reinstate", "record_registry_evidence"]),
    registry_evidence: z.object({ attested: z.literal(true), method: z.enum(["sijilat_portal", "sijilat_certificate_qr"]), reference: z.string().min(2).max(200), status: z.enum(["active", "expired", "cancelled", "suspended", "inactive"]), expires_at: z.iso.datetime({ offset: true }).nullable().optional(), supporting_document_id: z.string().max(64).nullable().optional() }).strict().optional().describe("record_registry_evidence: what the reviewer verified on the OFFICIAL register (attested)"),
    reason: z.string().max(1000).optional(), message: z.string().max(1000).optional(), documents: z.array(z.string().max(40)).max(10).optional(),
    licence_expires_at: z.iso.datetime({ offset: true }).optional(), legal_name_en: z.string().max(200).optional(), legal_name_ar: z.string().max(200).optional(),
    document_reviews: z.array(z.object({ id: z.string().max(64), status: z.enum(["accepted", "rejected"]), note: z.string().max(500).optional() }).strict()).max(20).optional(),
  }).strict(),
}, async (req, b, ctx) => {
  const reviewer = await qaReviewer(req.scope, ctx!.actor)
  const t = await qaTenant(req.scope, req.params.tenant)
  return adminDecide(req.scope, reviewer as any, t.id, b)
})
