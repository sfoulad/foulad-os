import { z } from "zod"
import { appRoute } from "../../_route"
import { redeemRegistrationInvitation } from "../../../../../lib/foulad/onboarding/provisioning"

/**
 * POST /sedra/app/onboarding/invitation — redeem a merchant REGISTRATION invitation (invitation-only registration).
 * Team invitations to an existing business use POST /sedra/app/invitations/redeem. reason codes: invalid_code,
 * invitation_used, invitation_already_redeemed, invitation_expired, invitation_revoked, wrong_account.
 */
export const POST = appRoute({ limit: 10, body: z.object({ code: z.string().min(6).max(40) }).strict() }, async (req, b, ctx) => redeemRegistrationInvitation(req.scope, ctx!.actor, b.code))
