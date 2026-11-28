import { appRoute } from "../../_route"
import { listAccounts } from "../../../../../lib/foulad/billing"

/** GET /sedra/app/admin/billing — Sedra billing accounts of every business (platform admins). Platform billing runs in sandbox. */
export const GET = appRoute({ superAdmin: true, limit: 30 }, async (req) => ({ mode: "sandbox", accounts: await listAccounts(req.scope) }))
