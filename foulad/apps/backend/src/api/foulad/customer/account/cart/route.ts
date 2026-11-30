import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET/POST /sedra/customer/account/cart — your open cart at this store (recover it on any device). */
export const GET = route({}, async (req, _b, id, tenant) => {
  if (!tenant) throw new FouladError("invalid_input", "Store key required")
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const out: any = await A.savedCart(req.scope, id!, tenant)
  if (since === null || !out.cart_id) return out
  // A cart saved before this phone session may hold an earlier owner's items and address.
  const cart = await (req.scope as any).resolve("cart").retrieveCart(out.cart_id).catch(() => null)
  return filterVisible(cart ? [cart] : [], since).length ? out : { cart_id: null }
})
export const POST = route({ limit: 60, body: z.object({ cart_id: z.string().max(64).nullable() }).strict() }, async (req, b, id, tenant) => { if (!tenant) throw new FouladError("invalid_input", "Store key required"); return A.rememberCart(req.scope, id!, tenant, b.cart_id) })
