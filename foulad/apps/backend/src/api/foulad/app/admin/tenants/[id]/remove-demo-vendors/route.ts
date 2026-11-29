import { z } from "zod"
import { appRoute } from "../../../../_route"
import { FouladError } from "../../../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../../../lib/foulad/pipeline"
import { audit } from "../../../../../../../lib/foulad/admin-audit"
import { removeDemoVendors } from "../../../../../../../lib/foulad/marketplace-cleanup"

/**
 * POST /sedra/app/admin/tenants/:id/remove-demo-vendors { confirm_handle, dry_run=true } — soft-delete sample and
 * test vendors of a marketplace (platform admins). Vendors with production orders or a real person are kept.
 * Orders and vendor order shares stay as sandbox history. Audited.
 */
export const POST = appRoute({ superAdmin: true, limit: 5, body: z.object({ confirm_handle: z.string(), dry_run: z.boolean().default(true) }).strict() }, async (req, b, ctx) => {
  const t = await resolveTenant(req.scope, req.params.id)
  if (!t) throw new FouladError("not_found", "Business not found")
  if (b.confirm_handle !== t.handle) throw new FouladError("invalid_input", "confirm_handle must equal the business handle")
  if (t.mode !== "marketplace") throw new FouladError("conflict", "Only marketplaces have vendors")
  const r = await removeDemoVendors(req.scope, t.id, { dryRun: b.dry_run })
  if (!b.dry_run) await audit(req.scope, ctx!.actor, t.id, "admin.marketplace.remove_demo_vendors", "sensitive", b, { removed: r.removed?.length ?? 0, kept: r.kept.length })
  return { tenant_id: t.id, handle: t.handle, ...r }
})
