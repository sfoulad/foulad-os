import { currencyDecimals } from "../money-precision"

/**
 * Pure builders of the adapter events (sfoulad/sedra-erp adapter/sedra_erp_adapter.py apply_event). Deterministic
 * event ids come from the source record, so re-emitting the same fact always yields the same id:
 *   order.invoiced   -> "ord_<order id>:invoiced"
 *   payment.captured -> "pay_<payment id>:captured"
 *
 * Money domain (docs/finance.md): only merchant sales (domain A) are emitted, from Medusa orders and payments. Sedra
 * subscriptions (billing) and marketplace commissions are never sources. Amounts are rounded to the currency's
 * decimals with Core's precision table (BHD 3). The ERP ledger is BHD only: other currencies are refused with
 * `unsupported_currency` and kept as a dead letter, never dropped.
 *
 * Personal data: the event carries the Core customer id and a display name the adapter uses to create the ERP
 * customer (or a walk-in key with a generic name). No email, phone or address is ever sent.
 */
export const invoicedEventId = (orderId: string) => `ord_${orderId}:invoiced`
export const capturedEventId = (paymentId: string) => `pay_${paymentId}:captured`
export const ERP_LEDGER_CURRENCY = "bhd"
export const WALKIN_KEY = "walkin"

export type AdapterLine = { sku: string; qty: number; price: number }
export type InvoicedEvent = {
  type: "order.invoiced"; event_id: string; order_id: string; date: string
  customer_id?: string; walkin_key?: string; customer_name: string | null
  lines: AdapterLine[]
  /** Core's own figures for reconciliation (ignored by the adapter). */
  core: { currency: string; vat_registered: boolean; item_subtotal: number; discount_total: number; item_tax_total: number; shipping_total: number; total: number }
}
export type CapturedEvent = { type: "payment.captured"; event_id: string; order_id: string; date: string; amount: number; core: { currency: string; provider_id: string | null } }
export type Built<T> = { ok: true; event: T } | { ok: false; reason: "unsupported_currency" | "no_lines" | "invalid_amount" }

export function roundMoney(v: unknown, currency: string): number {
  const d = currencyDecimals(currency)
  const n = Number(v ?? 0)
  if (!Number.isFinite(n)) return NaN
  // Round half away from zero on the decimal string to avoid binary float artefacts (1.0005 -> 1.001).
  const f = 10 ** d
  return Math.sign(n) * Math.round(Math.abs(n) * f + 1e-9) / f
}

/** The calendar date (YYYY-MM-DD) of an instant in the business's timezone. */
export function localDate(at: Date | string, timeZone = "Asia/Bahrain"): string {
  const d = at instanceof Date ? at : new Date(at)
  const fmt = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d)
  try {
    return fmt(timeZone)
  } catch {
    return fmt("Asia/Bahrain")
  }
}

const num = (v: unknown) => Number(v ?? 0)

/**
 * order.invoiced from a Medusa order (query.graph with the ORDER_FIELDS below). Each line's price is the net unit
 * price before VAT and after discounts ((subtotal - discount_subtotal) / quantity, currency decimals); the adapter
 * applies the business's VAT template itself. sku falls back to the variant id, then the line id.
 */
export function buildInvoicedEvent(order: any, opts: { timeZone?: string; vatRegistered: boolean }): Built<InvoicedEvent> {
  const cur = String(order.currency_code ?? "").toLowerCase()
  if (cur !== ERP_LEDGER_CURRENCY) return { ok: false, reason: "unsupported_currency" }
  const items: any[] = (order.items ?? []).filter((i: any) => num(i.quantity) > 0)
  if (!items.length) return { ok: false, reason: "no_lines" }
  const lines: AdapterLine[] = []
  let discount = 0
  for (const i of items) {
    const qty = num(i.quantity)
    const itemDiscount = i.discount_subtotal !== undefined && i.discount_subtotal !== null
      ? num(i.discount_subtotal)
      : (i.adjustments ?? []).reduce((s: number, a: any) => s + num(a.amount), 0)
    discount += itemDiscount
    const price = roundMoney((num(i.subtotal) - itemDiscount) / qty, cur)
    if (!Number.isFinite(price) || price < 0) return { ok: false, reason: "invalid_amount" }
    lines.push({ sku: String(i.variant_sku || i.variant_id || i.id), qty, price })
  }
  const name = [order.customer?.first_name, order.customer?.last_name].map((s: any) => String(s ?? "").trim()).filter(Boolean).join(" ")
  return {
    ok: true,
    event: {
      type: "order.invoiced",
      event_id: invoicedEventId(order.id),
      order_id: order.id,
      date: localDate(order.created_at, opts.timeZone),
      ...(order.customer_id ? { customer_id: String(order.customer_id) } : { walkin_key: WALKIN_KEY }),
      customer_name: order.customer_id ? name || null : "Walk-in customer",
      lines,
      core: {
        currency: cur,
        vat_registered: opts.vatRegistered,
        item_subtotal: roundMoney(items.reduce((s, i) => s + num(i.subtotal), 0), cur),
        discount_total: roundMoney(discount, cur),
        item_tax_total: roundMoney(items.reduce((s, i) => s + num(i.tax_total), 0), cur),
        shipping_total: roundMoney((order.shipping_methods ?? []).reduce((s: number, m: any) => s + num(m.amount), 0), cur),
        total: roundMoney(order.total ?? order.summary?.current_order_total ?? 0, cur),
      },
    },
  }
}

/** payment.captured from a Medusa payment with its captures. amount = the captured sum (currency decimals). */
export function buildCapturedEvent(payment: any, orderId: string, opts: { timeZone?: string }): Built<CapturedEvent> {
  const cur = String(payment.currency_code ?? "").toLowerCase()
  if (cur !== ERP_LEDGER_CURRENCY) return { ok: false, reason: "unsupported_currency" }
  const caps: any[] = payment.captures ?? []
  const captured = caps.length ? caps.reduce((s, c) => s + num(c.amount), 0) : num(payment.amount)
  const amount = roundMoney(captured, cur)
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: "invalid_amount" }
  const at = payment.captured_at ?? caps.map((c) => c.created_at).filter(Boolean).sort().pop() ?? new Date()
  return {
    ok: true,
    event: { type: "payment.captured", event_id: capturedEventId(payment.id), order_id: orderId, date: localDate(at, opts.timeZone), amount, core: { currency: cur, provider_id: payment.provider_id ?? null } },
  }
}

export const ORDER_FIELDS = [
  "id", "currency_code", "created_at", "customer_id", "sales_channel_id", "total", "metadata",
  "customer.first_name", "customer.last_name",
  "items.id", "items.quantity", "items.variant_id", "items.variant_sku", "items.subtotal", "items.discount_subtotal", "items.tax_total", "items.adjustments.amount",
  "shipping_methods.amount",
]

export const PAYMENT_FIELDS = ["id", "amount", "currency_code", "provider_id", "captured_at", "payment_collection_id", "captures.amount", "captures.created_at", "captures.created_by"]
