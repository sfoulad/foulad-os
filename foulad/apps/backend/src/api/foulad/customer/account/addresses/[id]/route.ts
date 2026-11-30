import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../../_lib"
import * as A from "../../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

const Addr = z.object({
  label: z.string().max(40).nullable().optional(), first_name: z.string().max(80).nullable().optional(), last_name: z.string().max(80).nullable().optional(), phone: z.string().max(30).nullable().optional(),
  country_code: z.string().length(2), city: z.string().max(80).nullable().optional(), area: z.string().max(80).nullable().optional(), block: z.string().max(20).nullable().optional(),
  road: z.string().max(40).nullable().optional(), building: z.string().max(40).nullable().optional(), flat: z.string().max(20).nullable().optional(), address_1: z.string().max(200).nullable().optional(),
  address_2: z.string().max(200).nullable().optional(), postal_code: z.string().max(20).nullable().optional(), province: z.string().max(80).nullable().optional(), instructions: z.string().max(300).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(), lng: z.number().min(-180).max(180).nullable().optional(), is_default: z.boolean().optional(),
  recipient_name: z.string().max(120).nullable().optional(), floor: z.string().max(10).nullable().optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), source: z.enum(["pin", "device_gps"]).optional(), confirmed: z.boolean().optional() }).strict().nullable().optional(),
}).strict()
/** POST (update) / DELETE /sedra/customer/account/addresses/:id. */
/** A phone session may change only addresses saved since its ownership anchor (ADR 0018). */
async function own(req: any, id: string) {
  const since = await requireSecondFactorFor(req, id, "history")
  if (since !== null) assertVisible((await createdAtOf(req.scope, "customer_address", [req.params.id])).get(req.params.id), since, "change")
}
export const POST = route({ limit: 30, body: Addr.partial() }, async (req, b, id) => { await own(req, id!); return { address: await A.updateAddress(req.scope, id!, req.params.id, b as any) } })
export const DELETE = route({ limit: 30 }, async (req, _b, id) => { await own(req, id!); return A.removeAddress(req.scope, id!, req.params.id) })
