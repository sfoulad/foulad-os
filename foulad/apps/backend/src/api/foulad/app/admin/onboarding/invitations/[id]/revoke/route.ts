import { appRoute } from "../../../../../_route"
import { ONBOARDING_MODULE } from "../../../../../../../../modules/onboarding"
import { FouladError } from "../../../../../../../../lib/foulad/errors"

/** POST /sedra/app/admin/onboarding/invitations/:id/revoke — cancel an unused registration invitation. */
export const POST = appRoute({ superAdmin: true }, async (req) => {
  const s = (req.scope as any).resolve(ONBOARDING_MODULE)
  const [inv] = await s.listRegistrationInvitations({ id: req.params.id }, { take: 1 })
  if (!inv) throw new FouladError("not_found", "Invitation not found")
  if (inv.status !== "pending") throw new FouladError("conflict", `Invitation is ${inv.status}`, { reason: `invitation_${inv.status}` })
  await s.updateRegistrationInvitations({ id: inv.id, status: "revoked" })
  return { id: inv.id, status: "revoked" }
})
