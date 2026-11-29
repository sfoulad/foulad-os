import { z } from "zod"
import { appRoute } from "../../_route"
import { provisionBusiness } from "../../../../../lib/foulad/onboarding/provisioning"

/**
 * POST /sedra/app/onboarding/provision — create the business from the saved draft on the approved free plan.
 * Requires the Idempotency-Key header. Returns status "provisioned" (with business) or "provisioning" (poll
 * GET /sedra/app/onboarding). Errors (reason): terms_not_accepted, no_draft, draft_incomplete, plus every
 * eligibility reason (phone_verification_required, registration_invitation_required, free_business_limit_reached,
 * free_plan_not_configured, free_plan_not_free, registration_unavailable); idempotency_conflict.
 */
export const POST = appRoute({
  limit: 10,
  body: z.object({
    application_id: z.string().max(64).optional(),
    accept_terms: z.object({ version: z.string().max(20), accepted: z.literal(true) }).strict(),
    declarations: z.object({ information_accurate: z.literal(true) }).strict().optional(),
  }).strict(),
}, async (req, b, ctx) => provisionBusiness(req.scope, ctx!.actor, req.headers["idempotency-key"] as string | undefined, b as any))
