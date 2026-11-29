import { z } from "zod"
import { appRoute } from "../../../_route"
import { ONBOARDING_MODULE } from "../../../../../../modules/onboarding"
import { createRegistrationInvitation } from "../../../../../../lib/foulad/onboarding/provisioning"

/** GET /sedra/app/admin/onboarding/invitations — merchant registration invitations (Platform Admin). */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const rows = await (req.scope as any).resolve(ONBOARDING_MODULE).listRegistrationInvitations({}, { take: 100, order: { created_at: "DESC" } })
  return { invitations: rows.map((r: any) => ({ id: r.id, email: r.email, phone_e164: r.phone_e164, note: r.note, status: r.status, expires_at: r.expires_at, used_by: r.used_by, used_at: r.used_at, created_at: r.created_at })) }
})

/** POST /sedra/app/admin/onboarding/invitations — create a single-use registration invitation; the code is shown once. */
export const POST = appRoute({ superAdmin: true, body: z.object({ email: z.email().max(254).optional(), phone_e164: z.string().regex(/^\+[1-9]\d{6,14}$/).optional(), note: z.string().max(200).optional(), days: z.number().int().min(1).max(60).optional() }).strict() }, async (req, b, ctx) =>
  createRegistrationInvitation(req.scope, ctx!.actor, b)
)
