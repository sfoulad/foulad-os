/**
 * The one allowlist every automated suite shares.
 *
 * REAL_BUSINESSES are real merchants and the Sedra Marketplace. They are ALWAYS treated as real: suites may read them
 * for isolation checks but never write to them, and they never count as QA. TEST_BUSINESSES are the businesses the
 * suites write to. QA classification in the backend uses settings.test_business, never these handles.
 * QA_FIXTURE_BUSINESSES are the ones qa-fixtures.mjs creates and flags. noqat and arab-backup are written to by suites
 * but their flag is NOT set by any suite: the owner decides their classification from the predeploy dry-run audit
 * (apps/backend/src/migration-scripts/qa-metrics-audit.ts).
 */
export const REAL_BUSINESSES = Object.freeze(["foulad-market", "foulad-store", "midad-store"])
export const TEST_BUSINESSES = Object.freeze(["qa-shop", "qa-market", "noqat", "arab-backup"])
export const QA_FIXTURE_BUSINESSES = Object.freeze(["qa-shop", "qa-market"])

export const isRealBusiness = (handle) => REAL_BUSINESSES.includes(handle)
export const isTestBusinessHandle = (handle) => TEST_BUSINESSES.includes(handle) && !isRealBusiness(handle)

/** Businesses a secrets file may list against a non-local target: the test businesses plus the Sedra Marketplace (read only). */
export const SECRETS_ALLOWED = Object.freeze([...TEST_BUSINESSES, "foulad-market"])

/**
 * Refuses to run when the secrets file could lead a suite to write to a real merchant: foulad-store is never allowed;
 * against a non-local target only SECRETS_ALLOWED may be listed.
 */
export function guardSecrets(S, { local }) {
  const listed = Object.keys(S?.tenants ?? {})
  if (listed.includes("foulad-store")) { console.error("Refusing: foulad-store is a real merchant and must never be used by test suites. Use qa-shop."); process.exit(2) }
  const unknown = listed.filter((h) => !SECRETS_ALLOWED.includes(h))
  if (!local && unknown.length) { console.error(`Refusing: secrets file lists non-demo businesses: ${unknown.join(", ")}`); process.exit(2) }
}

/** Throws before any write to a real business. */
export function assertWritable(handle) {
  if (isRealBusiness(handle)) throw new Error(`Refusing to write to the real business ${handle}`)
}
