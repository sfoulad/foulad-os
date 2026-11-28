import { appRoute } from "../../_route"
import { listSessions } from "../../../../../lib/foulad/profile"

/** GET /sedra/app/me/sessions — active sessions (include_ended=1 for revoked and expired). Tokens are never returned. */
export const GET = appRoute({}, async (req, _b, ctx) => ({ sessions: await listSessions(req.scope, ctx!.actor.id, ctx!.sessionId, (req.query as any).include_ended === "1"), current_session_id: ctx!.sessionId }))
