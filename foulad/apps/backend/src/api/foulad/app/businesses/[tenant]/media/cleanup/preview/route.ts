import { appRoute } from "../../../../../_route"
import { runCap } from "../../../../../_cap"

/** POST …/media/cleanup/preview — unused images and the space they take (nothing is deleted). */
export const POST = appRoute({ limit: 20 }, async (req, _b, ctx) => runCap(req, ctx, "media.unused", { limit: 200 }))
