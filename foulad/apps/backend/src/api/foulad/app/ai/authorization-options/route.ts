import { appRoute } from "../../_route"
import { authorizationOptions } from "../../../../../lib/foulad/ai-authorization"
import { verifiedGatewayCimd } from "../../../../../lib/foulad/client-ip"

/**
 * GET /sedra/app/ai/authorization-options?client_name&client_id&redirect_uri — what the consent page offers the
 * signed-in person: businesses they may connect (owner only), access levels with permissions, what stays human-only
 * and existing connections of the same assistant. Used by the Sedra MCP gateway and the Sedra app.
 * The client is shown as verified only with the gateway's signed Client ID Metadata Document attestation.
 */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const q = req.query as any
  const client_id = q.client_id ? String(q.client_id).slice(0, 200) : undefined
  const cimdAttested = !!client_id && verifiedGatewayCimd(req.headers as any) === client_id
  return authorizationOptions(req.scope, ctx!.actor, { name: q.client_name ? String(q.client_name).slice(0, 80) : undefined, client_id, redirect_uri: q.redirect_uri ? String(q.redirect_uri).slice(0, 500) : undefined }, { cimdAttested })
})
