import { z } from "zod"
import { appRoute } from "../../_route"
import { verifyGoogle, userForIdentity, issueSession } from "../../../../../lib/foulad/app-auth"

/** POST /foulad/app/auth/google — exchange a Google ID token for a Foulad session. */
export const POST = appRoute(
  { auth: false, limit: 20, body: z.object({ id_token: z.string().min(20).max(8000), nonce: z.string().max(200).optional(), device_name: z.string().max(80).optional() }) },
  async (req, b) => {
    const id = await verifyGoogle(b.id_token, b.nonce)
    const userId = await userForIdentity(req.scope, id)
    return issueSession(req.scope, userId, "google", b.device_name)
  }
)
