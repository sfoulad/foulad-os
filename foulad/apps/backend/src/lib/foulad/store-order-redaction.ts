/**
 * Store order responses never carry Sedra's staff-only order metadata.
 *
 * `GET /store/orders` and `GET /store/orders/:id` return the order's `metadata` (Medusa's default store fields). Some
 * keys there are written for the business, not the shopper:
 * - `note`: the merchant's internal note (orders.note.update, "never shown to the customer");
 * - `sedra_building_contribution`: the anonymous building-cache marker.
 * They are removed from every order in the response. Other keys (delivery snapshot, customer requests, etc.) are the
 * shopper's own data and stay as they are.
 */
export const STAFF_ONLY_ORDER_METADATA = ["note", "sedra_building_contribution"] as const

export function redactOrder<T>(order: T): T {
  const o = order as any
  if (!o || typeof o !== "object" || !o.metadata || typeof o.metadata !== "object") return order
  if (!STAFF_ONLY_ORDER_METADATA.some((k) => k in o.metadata)) return order
  const metadata = { ...o.metadata }
  for (const k of STAFF_ONLY_ORDER_METADATA) delete metadata[k]
  return { ...o, metadata }
}

export function redactStoreOrderBody(body: any) {
  if (!body || typeof body !== "object") return body
  let out = body
  if (out.order) out = { ...out, order: redactOrder(out.order) }
  if (Array.isArray(out.orders)) out = { ...out, orders: out.orders.map(redactOrder) }
  return out
}

/** Middleware for the stock store order routes: strips staff-only metadata from the JSON response. */
export function storeOrderMetadataRedaction() {
  return (_req: any, res: any, next: any) => {
    const json = res.json.bind(res)
    res.json = (body: any) => json(redactStoreOrderBody(body))
    next()
  }
}
