import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { updateDraft } from "../../../../../../../lib/foulad/website"

/** POST …/website/draft { theme_id?, branding?, home?, pages?, navigation?, footer?, seo?, contact?, social?, announcement? } (manager). Never publishes. */
export const POST = appRoute({ limit: 60, body: z.record(z.string(), z.unknown()) }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  const { theme_id, ...patch } = b as any
  const r = await updateDraft(req.scope, t.id, patch, theme_id)
  return { draft: r.site.draft, theme_id: r.site.theme_id, warnings: r.warnings }
})
