import { appRoute } from "../_route"
import { describeAccess } from "../_access"

/** GET /foulad/app/me — who am I, which experience to show, my businesses and vendor seats. */
export const GET = appRoute({}, async (req, _b, ctx) => describeAccess(req.scope, ctx!.actor))
