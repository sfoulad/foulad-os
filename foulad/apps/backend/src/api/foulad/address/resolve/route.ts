import { z } from "zod"
import { appRoute } from "../../app/_route"
import { resolveAddress } from "../../../../lib/foulad/address/core"

/**
 * POST /sedra/address/resolve — area and map location for a structured address (Bahrain: block, road, building).
 * status: building_match | area_match | not_found | invalid; requires_pin_confirmation tells the client to show the
 * map pin for the person to confirm. Public, rate-limited; no personal data is stored.
 */
// TODO(clientIp): the per-IP limit comes from appRoute; it moves to the Core-wide clientIp() helper (MCP workstream).
export const POST = appRoute({ auth: false, limit: 60, body: z.object({ country_code: z.string().length(2), block: z.string().max(10).optional(), road: z.string().max(10).optional(), building: z.string().max(10).optional() }).strict() }, async (req, b) => resolveAddress(req.scope, b))
