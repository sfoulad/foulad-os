import { z } from "zod"
import { appRoute } from "../../../_route"
import { revokeAllSessions } from "../../../../../../lib/foulad/profile"

/** POST /sedra/app/me/sessions/revoke-all { keep_current = true } — sign out everywhere; the calling session stays signed in unless keep_current is false. */
export const POST = appRoute({ limit: 10, body: z.object({ keep_current: z.boolean().default(true) }).strict() },
  async (req, b, ctx) => revokeAllSessions(req.scope, ctx!.actor, ctx!.sessionId, b.keep_current))
