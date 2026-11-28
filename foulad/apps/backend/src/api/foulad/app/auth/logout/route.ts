import { appRoute } from "../../_route"
import { revokeSession } from "../../../../../lib/foulad/app-auth"

/** POST /foulad/app/auth/logout — revoke this device's session. */
export const POST = appRoute({}, async (req, _b, ctx) => {
  await revokeSession(req.scope, ctx!.sessionId)
  return { signed_out: true }
})
