import { z } from "zod"
import { appRoute } from "../../_route"
import { signInWith } from "../../../../../lib/foulad/app-auth"

/** POST /sedra/app/auth/google — exchange a Google ID token for a Sedra session. */
export const POST = appRoute(
  { auth: false, limit: 20, body: z.object({ id_token: z.string().min(20).max(8000), nonce: z.string().max(200).optional(), device_name: z.string().max(80).optional() }) },
  async (req, b) => signInWith(req.scope, "google", b, b.device_name)
)
