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
