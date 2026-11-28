import { z } from "zod"
import { reconcileStock } from "../../../../lib/foulad/devices"
import { FouladError } from "../../../../lib/foulad/errors"
import { deviceRoute } from "../_handler"
const Body = z.object({ counts: z.array(z.object({ variant_id: z.string(), quantity: z.number().int().min(0).max(10000) })).min(1).max(200) }).strict()
/** POST /foulad/devices/reconcile — physical stock count after restocking. */
export const POST = deviceRoute("stock_reconciled", async (req, device) => {
  const p = Body.safeParse(req.body)
  if (!p.success) throw new FouladError("invalid_input", "Invalid counts", z.treeifyError(p.error))
  return reconcileStock(req.scope, device, p.data.counts)
})
