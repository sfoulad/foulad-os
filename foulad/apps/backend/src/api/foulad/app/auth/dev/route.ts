import { z } from "zod"
import { appRoute } from "../../_route"
import { signInWith } from "../../../../../lib/foulad/app-auth"

/** POST /sedra/app/auth/dev — development sign-in (simulators, CI). 404 unless FOULAD_DEV_AUTH_SECRET is set. */
export const POST = appRoute(
  { auth: false, limit: 10, body: z.object({ secret: z.string().max(200), email: z.string().max(200), device_name: z.string().max(80).optional() }) },
  async (req, b) => signInWith(req.scope, "dev", b, b.device_name)
)
