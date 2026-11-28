import { z } from "zod"
import { appRoute } from "../../../../_route"
import { unlinkIdentity } from "../../../../../../../lib/foulad/profile"

/** POST /sedra/app/me/identities/{provider|identity_id}/unlink { reauth? } — same as DELETE, with a body for reauth. */
export const POST = appRoute({ limit: 10, body: z.object({ reauth: z.object({ provider: z.string() }).passthrough().optional() }).strict() },
  async (req, b, ctx) => unlinkIdentity(req.scope, ctx!.actor, ctx!.sessionId, String(req.params.provider), b.reauth as any))
