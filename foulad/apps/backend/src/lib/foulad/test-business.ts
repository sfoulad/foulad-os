/**
 * Internal test businesses (QA fixtures and businesses created by the automated suites).
 *
 * A business is a test business when its handle starts with "qa-" or when a platform admin has set
 * `settings.test_business = true`. Test businesses:
 * - are excluded from production dashboards, financial reports and merchant counts;
 * - are hidden from public customers (marketplace directory, public storefront pages);
 * - are reported to the apps as `is_test_business: true` so they can be labelled.
 * The flag only ever removes visibility; it never deletes or rewrites records.
 */
type TenantLike = { handle?: string | null; settings?: Record<string, any> | null } | null | undefined

export function isTestBusiness(t: TenantLike): boolean {
  if (!t) return false
  if (/^qa-/.test(t.handle ?? "")) return true
  const s = typeof t.settings === "string" ? safeParse(t.settings) : t.settings
  return s?.test_business === true
}

/** SQL predicate (Postgres) that is true for test businesses; `alias` is the foulad_tenant alias. */
export function testBusinessSql(alias = "t") {
  return `(${alias}.handle like 'qa-%' or coalesce(${alias}.settings->>'test_business', 'false') = 'true')`
}

function safeParse(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}
