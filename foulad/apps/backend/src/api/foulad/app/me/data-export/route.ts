import { appRoute } from "../../_route"
import { exportMyData } from "../../../../../lib/foulad/profile"

/** GET /sedra/app/me/data-export — a copy of the signed-in person's personal data (JSON). Audited. */
export const GET = appRoute({ limit: 5 }, async (req, _b, ctx) => exportMyData(req.scope, ctx!.actor))
