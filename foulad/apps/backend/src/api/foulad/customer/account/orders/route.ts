import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/orders?limit&offset — your orders (this store with a publishable key, every Sedra store without). */
export const GET = route({}, async (req, _b, id, tenant) => {
  // Phone session (ADR 0018): only orders placed since its ownership anchor.
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const out = await A.listOrders(req.scope, id!, { tenantId: tenant, limit: Number((req.query as any).limit ?? 20) || 20, offset: Number((req.query as any).offset ?? 0) || 0 })
  if (since === null) return out
  const orders = filterVisible(out.orders, since)
  return { ...out, orders, count: orders.length, restricted: true, prompts: ["add_email"] }
})
