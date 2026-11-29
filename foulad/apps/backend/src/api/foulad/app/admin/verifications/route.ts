import { appRoute } from "../../_route"
import { reviewQueue } from "../../../../../lib/foulad/onboarding/verification"

/** GET /sedra/app/admin/verifications?status=a,b&country&q&limit&offset — review queue with counts per status (Platform Admin). */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const q = req.query as any
  return reviewQueue(req.scope, { status: q.status ? String(q.status).split(",") : undefined, country: q.country, q: q.q ? String(q.q).slice(0, 80) : undefined, limit: q.limit ? Number(q.limit) : undefined, offset: q.offset ? Number(q.offset) : undefined })
})
