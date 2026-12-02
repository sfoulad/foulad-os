/**
 * Decimal-precision check for money amounts entered as JSON numbers (BHD has 3 decimals, USD 2).
 *
 * `Math.round(n * 1000) === n * 1000` is wrong for binary floats: 1.005 * 1000 is 1004.9999999999999 and
 * 4.03 * 1000 is 4030.0000000000005, so valid amounts were rejected. The scaled value is compared with its nearest
 * integer within a tolerance instead. The tolerance is absolute for small amounts and relative for large ones (the
 * spacing of doubles grows with magnitude), and always far below the 0.5 that separates a real extra digit
 * (1.0005 scales to 1000.5).
 */
export function hasAtMostDecimals(n: number, decimals: number): boolean {
  if (typeof n !== "number" || !Number.isFinite(n)) return false
  const scaled = Math.abs(n) * 10 ** decimals
  const tolerance = Math.max(1e-6, scaled * 1e-12)
  return Math.abs(Math.round(scaled) - scaled) < tolerance
}

/**
 * ISO 4217 minor units for the currencies Sedra handles. One table for every validator, formatter and gateway
 * amount: three decimals for the dinar family (BHD, KWD, OMR, JOD, TND, LYD, IQD), two for everything else (SAR, AED,
 * QAR, USD, EUR, GBP ...). Zero-decimal currencies (JPY, KRW) are not modelled: the platform has always treated them
 * as two-decimal and no supported market uses them.
 */
const THREE_DECIMALS = new Set(["bhd", "kwd", "omr", "jod", "tnd", "lyd", "iqd"])

/** Number of minor-unit digits of a currency code (case-insensitive); 2 when unknown. */
export function currencyDecimals(currency: string): number {
  const c = String(currency ?? "").toLowerCase()
  return THREE_DECIMALS.has(c) ? 3 : 2
}

/** True when the amount has at most the currency's decimals (see hasAtMostDecimals). */
export const hasAtMostCurrencyDecimals = (n: number, currency: string): boolean => hasAtMostDecimals(n, currencyDecimals(currency))
