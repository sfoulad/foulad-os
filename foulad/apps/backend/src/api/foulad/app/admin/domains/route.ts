import { appRoute } from "../../_route"
import { domainStatuses } from "../../../../../lib/foulad/domains"

/** GET /sedra/app/admin/domains — every configured business domain with live DNS and HTTPS status (cached 10 min). */
export const GET = appRoute({ superAdmin: true, limit: 20 }, async (req) => ({ domains: await domainStatuses(req.scope, (req.query as any).refresh === "1") }))
