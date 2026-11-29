import { z } from "zod"
import { appRoute } from "../../app/_route"
import { AddressInput, validateAddress } from "../../../../lib/foulad/address/core"

/**
 * POST /sedra/address/validate { purpose: delivery|location|profile, address } — validates and normalizes an
 * address (errors per field, warnings, the normalized SedraAddress v1). Public, rate-limited; nothing is stored.
 */
// TODO(clientIp): the per-IP limit comes from appRoute; it moves to the Core-wide clientIp() helper (MCP workstream).
export const POST = appRoute({ auth: false, limit: 60, body: z.object({ purpose: z.enum(["delivery", "location", "profile"]), address: AddressInput }).strict() }, async (req, b) => {
  const v = await validateAddress(req.scope, b.address, b.purpose)
  return { ok: v.ok, errors: v.errors, warnings: v.warnings, address: v.address, resolution: v.resolution }
})
