import { appRoute } from "../../../_route"
import { platformUsage } from "../../../../../../lib/foulad/native-ai/admin"

/** GET /sedra/app/admin/native-ai/usage?period=YYYY-MM — ledger totals by business, specialist, assignment and model. */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const p = String((req.query as any)?.period ?? "")
  return platformUsage(req.scope, /^\d{4}-\d{2}$/.test(p) ? p : undefined)
})
