import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import { eraseCustomer } from "../../../../../lib/foulad/customers"

/** POST /sedra/customer/account/delete { confirm: "DELETE" } — erases personal data and sign-in; stores keep their order records. */
export const POST = route({ limit: 5, body: z.object({ confirm: z.string().max(10) }).strict() }, async (req, b, id) => { await requireSecondFactorFor(req as any, id!, "delete"); return eraseCustomer(req.scope, id!, b.confirm) })
