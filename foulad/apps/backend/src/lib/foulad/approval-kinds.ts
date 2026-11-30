/**
 * How an approval request is presented to people: a kind (which review screen the app opens), a target and a
 * short human summary. Derived from the capability and its input; nothing new is stored.
 */
const KIND: Record<string, string> = {
  "website.publish": "website_publish", "website.rollback": "website_publish",
  "catalog.prices.bulk_update": "price_change", "catalog.variants.update": "price_change", "delivery.options.update": "price_change", "bookings.services.upsert": "price_change",
  // Partly gated for API clients (MCP-S-02 review): publishing, visible creates, activation and hiding paid options.
  "catalog.products.create": "price_change", "catalog.products.update": "price_change", "catalog.variants.create": "price_change",
  "delivery.options.create": "price_change", "delivery.options.delete": "price_change", "promotions.create": "price_change", "promotions.set_status": "price_change",
  "catalog.products.delete": "destructive", "catalog.variants.delete": "destructive",
  "orders.refund": "refund", "orders.cancel": "destructive",
  "payments.record": "payment_proposal", "payments.refund_record": "payment_proposal", "payments.confirm": "payment_proposal", "payments.reverse": "payment_proposal",
  "inventory.levels.set": "inventory_adjustment", "bookings.cancel_request": "destructive",
}
const SUMMARY: Record<string, { en: string; ar: string }> = {
  website_publish: { en: "Publish website changes", ar: "نشر تغييرات الموقع" },
  price_change: { en: "Change prices", ar: "تغيير الأسعار" },
  destructive: { en: "Delete or cancel", ar: "حذف أو إلغاء" },
  refund: { en: "Refund a payment", ar: "استرداد مبلغ" },
  payment_proposal: { en: "Proposed payment record: review and record it yourself", ar: "تسجيل دفعة مقترح: راجعه وسجّله بنفسك" },
  inventory_adjustment: { en: "Adjust stock", ar: "تعديل المخزون" },
  config_change: { en: "Change settings", ar: "تغيير الإعدادات" },
}
export function approvalPresentation(r: { capability: string; tenant_id: string; input?: any; preview?: any }) {
  const kind = KIND[r.capability] ?? "config_change"
  const i = r.input ?? {}
  const target = r.capability.startsWith("website.") ? { type: "website", id: r.tenant_id }
    : i.order_id ? { type: "order", id: i.order_id } : i.booking_id ? { type: "booking", id: i.booking_id }
    : i.record_id ? { type: "payment_record", id: i.record_id } : i.id ? { type: r.capability.split(".")[0], id: i.id } : { type: "business", id: r.tenant_id }
  const s = SUMMARY[kind]
  const amount = i.amount !== undefined ? ` (${i.amount}${i.method ? `, ${i.method}` : ""})` : ""
  return { kind, target, summary: { en: s.en + amount, ar: s.ar + amount } }
}
