import { appRoute } from "../../_route"
import { registryView } from "../../../../../lib/foulad/platform-domains"

/**
 * GET /sedra/app/admin/platform-domains — the platform domain registry (storefront networks such as sedra.one):
 * status, branding, countries, languages, default theme, membership mode, eligibility, commercial terms and
 * reserved paths, plus the global rules every domain inherits. Platform admins only. Read-only in this slice.
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => registryView(req.scope))
