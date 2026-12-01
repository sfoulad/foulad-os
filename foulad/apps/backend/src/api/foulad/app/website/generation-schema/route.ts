import "../../../../../lib/foulad/capabilities"
import { appRoute } from "../../_route"
import { invoke } from "../../../../../lib/foulad/pipeline"
import { FouladError } from "../../../../../lib/foulad/errors"

/**
 * GET /sedra/app/website/generation-schema?target=site|section|campaign_overlay|copy&theme_id — guided-generation JSON
 * Schemas for the app's on-device model (website.generation_schema; docs/contracts/apple-fm.md).
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const q = req.query as any
  const input: any = { target: q.target ?? "site", ...(q.theme_id ? { theme_id: String(q.theme_id) } : {}) }
  const r: any = await invoke(req.scope, ctx!.actor, { capability: "website.generation_schema", input }, { channel: "app" })
  if (!r.ok) throw new FouladError(r.error.code, r.error.message, r.error.details, r.error.user_message)
  return r.data
})
