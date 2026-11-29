import { z } from "zod"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

const Addr = z.object({
  label: z.string().max(40).nullable().optional(), first_name: z.string().max(80).nullable().optional(), last_name: z.string().max(80).nullable().optional(), phone: z.string().max(30).nullable().optional(),
  country_code: z.string().length(2), city: z.string().max(80).nullable().optional(), area: z.string().max(80).nullable().optional(), block: z.string().max(20).nullable().optional(),
  road: z.string().max(40).nullable().optional(), building: z.string().max(40).nullable().optional(), flat: z.string().max(20).nullable().optional(), address_1: z.string().max(200).nullable().optional(),
  address_2: z.string().max(200).nullable().optional(), postal_code: z.string().max(20).nullable().optional(), province: z.string().max(80).nullable().optional(), instructions: z.string().max(300).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(), lng: z.number().min(-180).max(180).nullable().optional(), is_default: z.boolean().optional(),
}).strict()
/** GET/POST /sedra/customer/account/addresses — saved addresses (label, area, block, road, building, flat, instructions, map point). */
export const GET = route({}, async (req, _b, id) => ({ addresses: await A.listAddresses(req.scope, id!) }))
export const POST = route({ limit: 30, body: Addr }, async (req, b, id) => ({ address: await A.addAddress(req.scope, id!, b as any) }))
