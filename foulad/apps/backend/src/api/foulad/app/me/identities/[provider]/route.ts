import { appRoute } from "../../../_route"
import { unlinkIdentity } from "../../../../../../lib/foulad/profile"

/**
 * DELETE /sedra/app/me/identities/{provider|identity_id} — unlink a sign-in method.
 * 409 reason=last_sign_in_method for the only method; 403 reason=recent_auth_required when the session is older
 * than 10 minutes (then use POST .../unlink with reauth).
 */
export const DELETE = appRoute({ limit: 10 }, async (req, _b, ctx) => unlinkIdentity(req.scope, ctx!.actor, ctx!.sessionId, String(req.params.provider)))
