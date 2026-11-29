import { appRoute } from "../../../_route"
import { ADDRESS_MODULE } from "../../../../../../modules/address"

/** GET /sedra/app/admin/address/blocks?country=bh&q=&limit&offset — geographic reference units (Platform Admin). */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const q = req.query as any
  const filter: any = { country_code: String(q.country ?? "bh"), unit: "block" }
  if (q.q) filter.$or = [{ code: { $like: `${String(q.q).replace(/[^0-9]/g, "")}%` } }, { area_name: { $ilike: `%${String(q.q).slice(0, 40)}%` } }]
  const [rows, count] = await (req.scope as any).resolve(ADDRESS_MODULE).listAndCountGeoAreas(filter, { take: Math.min(Number(q.limit ?? 100), 500), skip: Number(q.offset ?? 0), order: { code: "ASC" } })
  return { blocks: rows.map((r: any) => ({ code: r.code, area_name: r.area_name, area_name_ar: r.area_name_ar, region: r.region, region_ar: r.region_ar, lat: r.lat, lng: r.lng, radius_m: r.radius_m, evidence_points: r.evidence_points, source: r.source, source_extracted_at: r.source_extracted_at, curated_by: r.curated_by })), count }
})
