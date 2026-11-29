import { z } from "zod"
import { appRoute } from "../../../../_route"
import { ADDRESS_MODULE } from "../../../../../../../modules/address"
import { FouladError } from "../../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../../lib/foulad/admin-audit"

/** POST /sedra/app/admin/address/blocks/:code { country?, area_name, area_name_ar } — curate the area name of a block. */
export const POST = appRoute({ superAdmin: true, body: z.object({ country: z.string().length(2).default("bh"), area_name: z.string().max(80).nullable(), area_name_ar: z.string().max(80).nullable().optional() }).strict() }, async (req, b, ctx) => {
  const s = (req.scope as any).resolve(ADDRESS_MODULE)
  const code = String(req.params.code).replace(/[^0-9]/g, "")
  const [row] = await s.listGeoAreas({ country_code: b.country, unit: "block", code }, { take: 1 })
  const patch = { area_name: b.area_name, area_name_ar: b.area_name_ar ?? null, curated_by: ctx!.actor.id }
  const saved = row ? await s.updateGeoAreas({ id: row.id, ...patch }) : await s.createGeoAreas({ country_code: b.country, unit: "block", code, source: "curated", ...patch })
  if (!code) throw new FouladError("invalid_input", "Block number required")
  await audit(req.scope, ctx!.actor, null, "platform.address.block.curate", "write", { code, ...patch }, null)
  return { block: { code: saved.code, area_name: saved.area_name, area_name_ar: saved.area_name_ar, region: saved.region } }
})
