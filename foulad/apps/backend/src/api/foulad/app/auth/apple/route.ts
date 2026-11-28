import { z } from "zod"
import { appRoute } from "../../_route"
import { verifyApple, userForIdentity, issueSession } from "../../../../../lib/foulad/app-auth"

/** POST /foulad/app/auth/apple — exchange a Sign in with Apple identity token for a Foulad session. */
export const POST = appRoute(
  { auth: false, limit: 20, body: z.object({ identity_token: z.string().min(20).max(8000), nonce: z.string().min(16).max(200), full_name: z.string().max(120).optional(), device_name: z.string().max(80).optional() }) },
  async (req, b) => {
    const id = await verifyApple(b.identity_token, b.nonce, b.full_name)
    const userId = await userForIdentity(req.scope, id)
    return issueSession(req.scope, userId, "apple", b.device_name)
  }
)
