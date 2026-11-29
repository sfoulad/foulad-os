import { z } from "zod"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET/POST /sedra/customer/account/profile — name, phone, preferred language; email and sign-in methods are read-only here. */
export const GET = route({}, async (req, _b, id) => A.getProfile(req.scope, id!))
export const POST = route({ limit: 30, body: z.object({ first_name: z.string().max(80).nullable().optional(), last_name: z.string().max(80).nullable().optional(), phone: z.string().max(30).nullable().optional(), preferred_language: z.enum(["en", "ar"]).nullable().optional() }).strict() }, async (req, b, id) => A.updateProfile(req.scope, id!, b))
