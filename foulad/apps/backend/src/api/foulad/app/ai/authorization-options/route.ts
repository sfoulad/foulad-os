import { appRoute } from "../../_route"
import { authorizationOptions } from "../../../../../lib/foulad/ai-authorization"

/**
 * GET /sedra/app/ai/authorization-options?client_name&client_id&redirect_uri — what the consent page offers the
 * signed-in person: businesses they may connect (owner only), access levels with permissions, what stays human-only
 * and existing connections of the same assistant. Used by the Sedra MCP gateway and the Sedra app.
 */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const q = req.query as any
  return authorizationOptions(req.scope, ctx!.actor, { name: q.client_name ? String(q.client_name).slice(0, 80) : undefined, client_id: q.client_id ? String(q.client_id).slice(0, 200) : undefined, redirect_uri: q.redirect_uri ? String(q.redirect_uri).slice(0, 500) : undefined })
})
