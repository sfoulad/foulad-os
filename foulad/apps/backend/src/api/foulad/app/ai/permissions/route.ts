import { appRoute } from "../../_route"
import { PERMISSION_CATALOG } from "../../../../../lib/foulad/ai-authorization"

/** GET /sedra/app/ai/permissions — AI access levels, permissions (en/ar) and what always stays human-only. Public. */
export const GET = appRoute({ auth: false }, async () => PERMISSION_CATALOG())
