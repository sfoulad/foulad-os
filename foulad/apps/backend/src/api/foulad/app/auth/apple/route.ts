import { z } from "zod"
import { appRoute } from "../../_route"
import { signInWith } from "../../../../../lib/foulad/app-auth"

/** POST /sedra/app/auth/apple — exchange a Sign in with Apple identity token for a Sedra session. */
export const POST = appRoute(
  { auth: false, limit: 20, body: z.object({ identity_token: z.string().min(20).max(8000), nonce: z.string().min(16).max(200), full_name: z.string().max(120).optional(), device_name: z.string().max(80).optional() }) },
  async (req, b) => signInWith(req.scope, "apple", b, b.device_name)
)
