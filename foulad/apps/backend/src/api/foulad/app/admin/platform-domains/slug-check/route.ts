import { appRoute } from "../../../_route"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { checkSlugOn } from "../../../../../../lib/foulad/platform-domains"

/**
 * GET /sedra/app/admin/platform-domains/slug-check?hostname=<platform domain>&slug=<slug> — validates a merchant
 * slug against the global and per-domain reserved paths and prefixes. Platform admins only. Validation only:
 * availability on the default domain is GET /sedra/app/website-address?address=.
 */
export const GET = appRoute({ superAdmin: true, limit: 120 }, async (req) => {
  const q = req.query as any
  if (typeof q.hostname !== "string" || typeof q.slug !== "string") throw new FouladError("invalid_input", "hostname and slug are required")
  return checkSlugOn(req.scope, q.hostname.slice(0, 253), q.slug.slice(0, 80))
})
