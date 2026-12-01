/**
 * VAT display (pure, unit-tested). Core adds VAT only for VAT-registered businesses (owner directive 2026-12-01), so
 * the storefront shows a VAT line only when the cart or order actually carries VAT (tax_total > 0), and mentions VAT
 * before checkout only for a business that charges it (tenant.vat_registered). No VAT: no VAT line, no VAT wording.
 */
export function showsVat(o: { tax_total?: unknown } | null | undefined): boolean {
  const n = Number(o?.tax_total ?? 0)
  return Number.isFinite(n) && n > 0
}

/** The note under the cart totals (before an address and delivery are chosen). */
export function cartTotalsNote(locale: string, vatRegistered: boolean): string {
  const ar = locale === "ar"
  if (vatRegistered) return ar ? "تُحسب رسوم التوصيل وضريبة القيمة المضافة عند إتمام الطلب." : "Delivery and VAT are calculated at checkout."
  return ar ? "تُحسب رسوم التوصيل عند إتمام الطلب." : "Delivery is calculated at checkout."
}

export type TotalsLine = { key: "subtotal" | "discount" | "shipping" | "tax" | "total"; amount: number }

const digitsOf = (currency: string | undefined) => (["BHD", "KWD", "OMR", "JOD"].includes(String(currency ?? "").toUpperCase()) ? 3 : 2)
const num = (v: unknown) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * The lines shown under a cart, checkout or order, in display order. They always add up to the total:
 *   item_subtotal (items before tax and discounts) - discount_subtotal + shipping_subtotal (before tax) + tax_total
 * which is how Medusa computes `total`. The tax-inclusive item_total, subtotal (items AND shipping) and
 * shipping_total must not be mixed with tax_total: that counted VAT or shipping twice. Amounts are rounded to the
 * currency's minor unit; a rounding remainder is carried by the VAT line (or the discount line), never invented.
 */
export function totalsLines(o: any): TotalsLine[] {
  const f = 10 ** digitsOf(o?.currency_code)
  const r = (v: unknown) => Math.round(num(v) * f)
  // Older responses without the pre-tax fields: fall back to what they carry (no VAT then, as before this change).
  const items = r(o?.item_subtotal ?? o?.item_total ?? 0)
  const discount = r(o?.discount_subtotal ?? o?.discount_total ?? 0)
  const shipping = r(o?.shipping_subtotal ?? o?.shipping_total ?? 0)
  const total = r(o?.total)
  let tax = showsVat(o) ? r(o.tax_total) : 0
  let disc = discount > 0 ? discount : 0
  const rest = total - (items - disc + shipping + tax)
  if (rest !== 0 && Math.abs(rest) <= 2) {
    if (tax > 0) tax += rest
    else if (disc > 0) disc -= rest
  }
  const lines: TotalsLine[] = [{ key: "subtotal", amount: items / f }]
  if (disc > 0) lines.push({ key: "discount", amount: -disc / f })
  lines.push({ key: "shipping", amount: shipping / f })
  if (tax > 0) lines.push({ key: "tax", amount: tax / f })
  lines.push({ key: "total", amount: total / f })
  return lines
}
