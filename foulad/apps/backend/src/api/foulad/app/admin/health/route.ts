import { appRoute } from "../../_route"
import { platformHealth } from "../../../../../lib/foulad/platform-health"

/** GET /sedra/app/admin/health — per-service health: Postgres, Redis, jobs, MCP, website, portal, storefronts (super admin). */
export const GET = appRoute({ superAdmin: true, limit: 30 }, async (req) => platformHealth(req.scope))
