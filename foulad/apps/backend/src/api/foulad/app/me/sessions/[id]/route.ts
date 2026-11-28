import { appRoute } from "../../../_route"
import { getSession, revokeOwnSession } from "../../../../../../lib/foulad/profile"

/** GET /sedra/app/me/sessions/{id} — one of the signed-in person's sessions. */
export const GET = appRoute({}, async (req, _b, ctx) => ({ session: await getSession(req.scope, ctx!.actor.id, ctx!.sessionId, String(req.params.id)) }))
/** DELETE /sedra/app/me/sessions/{id} — revoke it; its refresh token stops working immediately. */
export const DELETE = appRoute({ limit: 30 }, async (req, _b, ctx) => revokeOwnSession(req.scope, ctx!.actor, ctx!.sessionId, String(req.params.id)))
