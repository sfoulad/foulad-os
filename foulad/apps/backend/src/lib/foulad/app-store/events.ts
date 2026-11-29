/**
 * Events an installed app can subscribe to. An app receives an event only when the business granted it (and the
 * scope that covers the event's data). Names are stable; payloads only gain fields (additive rule).
 * status "available" = delivered today; "planned" = accepted in manifests, delivery not wired yet.
 */
export type EventDef = { scope: string | null; status: "available" | "planned"; description: string }

export const APP_EVENTS: Record<string, EventDef> = {
  "app.ping": { scope: null, status: "available", description: "Test event sent when someone presses Send test event (sandbox testing)." },
  "app.installed": { scope: null, status: "available", description: "The app was activated in a business (first activation and reactivation)." },
  "app.deactivated": { scope: null, status: "available", description: "The business paused the app. No other events are sent until it is activated again." },
  "app.uninstalled": { scope: null, status: "available", description: "The business removed the app. Its Sedra credential is already revoked; delete the business's data as your terms say." },
  "app.permissions_changed": { scope: null, status: "available", description: "Granted scopes or events changed. Payload lists what is granted now." },
  "app.config_changed": { scope: null, status: "available", description: "Non-secret settings changed (secret values are never sent)." },
  "order.created": { scope: "orders:read", status: "planned", description: "A new order was placed (ids and totals; customer contact masked)." },
  "order.updated": { scope: "orders:read", status: "planned", description: "Order status, payment or fulfilment changed." },
  "order.canceled": { scope: "orders:read", status: "planned", description: "An order was canceled." },
  "fulfillment.created": { scope: "orders:read", status: "planned", description: "A fulfilment (shipment) was created." },
  "refund.completed": { scope: "orders:read", status: "planned", description: "A refund completed." },
  "product.created": { scope: "catalog:read", status: "planned", description: "A product was created." },
  "product.updated": { scope: "catalog:read", status: "planned", description: "A product or its prices changed." },
  "product.deleted": { scope: "catalog:read", status: "planned", description: "A product was deleted." },
  "inventory.low_stock": { scope: "inventory:read", status: "planned", description: "Stock of a variant fell below its threshold." },
  "booking.created": { scope: "bookings:read", status: "planned", description: "A reservation was booked." },
  "booking.canceled": { scope: "bookings:read", status: "planned", description: "A reservation was canceled." },
  "customer.created": { scope: "customers:read", status: "planned", description: "A customer joined the business (contact masked)." },
  "website.published": { scope: "storefront:read", status: "planned", description: "A new website version was published." },
}
export const APP_EVENT_NAMES = Object.keys(APP_EVENTS) as [string, ...string[]]
/** Lifecycle events every active installation with a webhook receives (no grant needed; they carry no business data). */
export const LIFECYCLE_EVENTS = Object.keys(APP_EVENTS).filter((e) => e.startsWith("app."))
