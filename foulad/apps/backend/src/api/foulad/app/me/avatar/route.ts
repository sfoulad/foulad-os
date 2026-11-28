import { z } from "zod"
import { appRoute } from "../../_route"
import { removeAvatar, setAvatar } from "../../../../../lib/foulad/profile"

/**
 * POST /sedra/app/me/avatar { image_base64, content_type? } — upload or replace the signed-in person's photo.
 * PNG, JPEG or WebP (checked by content), at most 2 MB. Stored in Sedra media; returns avatar_url.
 */
export const POST = appRoute({ limit: 10, body: z.object({ image_base64: z.string().min(16).max(3_000_000), content_type: z.enum(["image/png", "image/jpeg", "image/webp"]).optional() }).strict() },
  async (req, b, ctx) => setAvatar(req.scope, ctx!.actor, b.image_base64, b.content_type))

/** DELETE /sedra/app/me/avatar — remove the photo. */
export const DELETE = appRoute({ limit: 10 }, async (req, _b, ctx) => removeAvatar(req.scope, ctx!.actor))
