import { bookingRoute } from "../_shared"
import { loadServiceContext } from "../../../../../lib/foulad/booking/availability"
import { FouladError } from "../../../../../lib/foulad/errors"
import { ownerTenantOfService } from "../_shared"

/** GET /store/sedra/booking/staff?service_id&location_id — who can provide the service (names only, never schedules). */
export const GET = bookingRoute({}, async (req, t) => {
  const q = req.query as any
  if (!q.service_id || !q.location_id) throw new FouladError("invalid_input", "service_id and location_id are required")
  const owner = await ownerTenantOfService(req, t.id, String(q.service_id))
  const { staff } = await loadServiceContext({ container: req.scope, tenantId: owner }, String(q.service_id), String(q.location_id))
  return { staff: staff.map((s: any) => ({ id: s.id, name: s.display_name, title: s.title, specialties: s.specialties ?? [] })) }
})
