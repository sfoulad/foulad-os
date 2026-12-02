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
