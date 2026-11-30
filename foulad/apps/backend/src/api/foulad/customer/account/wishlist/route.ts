import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET/POST /sedra/customer/account/wishlist — saved products ({ product_id, variant_id? } on a store). */
export const GET = route({}, async (req, _b, id, tenant) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  return { items: filterVisible(await A.listWishlist(req.scope, id!, tenant), since, (i: any) => i.added_at) }
})
export const POST = route({ limit: 60, body: z.object({ product_id: z.string().max(64), variant_id: z.string().max(64).optional() }).strict() }, async (req, b, id, tenant) => {
  if (!tenant) throw new FouladError("invalid_input", "Save products from the store's website")
  return A.addToWishlist(req.scope, id!, tenant, b.product_id, b.variant_id)
})
