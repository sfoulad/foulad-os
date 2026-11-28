import { z } from "zod"
import { appRoute } from "../../_route"
import { getProfile, updateProfile } from "../../../../../lib/foulad/profile"

/** GET /sedra/app/me/profile — the signed-in person's profile (any role). */
export const GET = appRoute({}, async (req, _b, ctx) => ({ profile: await getProfile(req.scope, ctx!.actor.id) }))

const Body = z.object({
  full_name: z.string().trim().max(120).nullable().optional(),
  first_name: z.string().trim().max(60).nullable().optional(),
  last_name: z.string().trim().max(60).nullable().optional(),
  display_name: z.string().trim().max(60).nullable().optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/).nullable().optional(),
  locale: z.enum(["en", "ar"]).nullable().optional(),
  preferences: z.object({ notifications: z.record(z.string(), z.boolean()).optional() }).strict().optional(),
}).strict()

/**
 * PATCH (or POST) /sedra/app/me/profile — partial update. full_name splits into first/last name.
 * phone is contact information only (phone_verified is always false; it is not a sign-in method).
 */
const update = appRoute({ limit: 30, body: Body }, async (req, b, ctx) => ({ profile: await updateProfile(req.scope, ctx!.actor, b) }))
export const PATCH = update
export const POST = update
