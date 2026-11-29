import { appRoute } from "../../../../_route"
import { runCap } from "../../../../_cap"

/** PATCH …/media/:id { alt?: {en,ar}, title?, tags? } — alt text and tags (operators). */
export const PATCH = appRoute({ limit: 60 }, async (req, b: any, ctx) => runCap(req, ctx, "media.update", { id: req.params.id, ...(b ?? {}) }, { write: true }))
export const POST = PATCH
/** DELETE …/media/:id — deletes an unused image; 409 in_use while the website or a product uses it (managers). */
export const DELETE = appRoute({ limit: 30 }, async (req, _b, ctx) => runCap(req, ctx, "media.delete", { id: req.params.id }, { write: true }))
