import { z } from "zod"
import { appRoute } from "../../../_route"
import { reconcileCustomers } from "../../../../../../lib/foulad/customers"

/** POST /sedra/app/admin/customers/reconcile { dry_run = true } — customer migration report and link backfill (super admin, audited). */
export const POST = appRoute({ superAdmin: true, limit: 10, body: z.object({ dry_run: z.boolean().default(true) }).strict() },
  async (req, b, ctx) => reconcileCustomers(req.scope, ctx!.actor, b.dry_run))
