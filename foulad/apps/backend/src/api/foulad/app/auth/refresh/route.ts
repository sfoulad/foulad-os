import { z } from "zod"
import { appRoute } from "../../_route"
import { detectReuse, refreshSession } from "../../../../../lib/foulad/app-auth"
import { FouladError } from "../../../../../lib/foulad/errors"

/** POST /foulad/app/auth/refresh — rotate the refresh token. Reusing an old one revokes the session. */
export const POST = appRoute({ auth: false, limit: 60, body: z.object({ refresh_token: z.string().min(20).max(200) }) }, async (req, b) => {
  if (await detectReuse(req.scope, b.refresh_token)) throw new FouladError("unauthenticated", "Refresh token reuse detected; session revoked. Sign in again.")
  return refreshSession(req.scope, b.refresh_token)
})
