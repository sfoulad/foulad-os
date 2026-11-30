import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import { customerDataExport } from "../../../../../lib/foulad/customers"

/** GET /sedra/customer/account/export — everything Sedra holds about you (JSON). */
export const GET = route({ limit: 5 }, async (req, _b, id) => { await requireSecondFactorFor(req as any, id!, "export"); return customerDataExport(req.scope, id!) })
