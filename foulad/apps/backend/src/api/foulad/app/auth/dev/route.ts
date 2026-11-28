import { z } from "zod"
import { appRoute } from "../../_route"
import { verifyDev, userForIdentity, issueSession } from "../../../../../lib/foulad/app-auth"

/** POST /foulad/app/auth/dev — development sign-in (simulators, CI). 404 unless FOULAD_DEV_AUTH_SECRET is set. */
export const POST = appRoute(
  { auth: false, limit: 10, body: z.object({ secret: z.string().max(200), email: z.string().max(200), device_name: z.string().max(80).optional() }) },
  async (req, b) => {
    const id = verifyDev(b.secret, b.email)
    const userId = await userForIdentity(req.scope, id)
    return issueSession(req.scope, userId, "dev", b.device_name)
  }
)
