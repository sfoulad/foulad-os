import crypto from "crypto"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { QA_CTES, TEST_IDENTITY_FLAG, qaApplicationSql, testTenantFlagSql } from "./production-metrics"

/**
 * READ-ONLY report for the owner (changes nothing). Two parts:
 *
 * 1. `businesses`: for the two businesses the suites write to without a qa- handle (noqat, arab-backup), the facts
 *    the owner needs to decide their status: current flags, non-test members, non-test customers, real orders and
 *    payments, live payment accounts, published storefront and domains, creation date. Nothing about them changes.
 * 2. `qa_seller_applications`: pending seller applications that a later, owner-approved step would withdraw (QA by
 *    authoritative flags: a flagged applicant or a flagged test marketplace), by status, age, target classification
 *    and applicant classification, with short sha256 hashes of their ids.
 *
 * Output: aggregates and booleans only. Ids appear only as 12-character sha256 hashes; no emails, names or inputs.
 * Each query is isolated: one that fails is reported as { error } and the rest still run.
 */
type C = any
const pg = (c: C) => c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
export const hashId = (id: string) => crypto.createHash("sha256").update(String(id)).digest("hex").slice(0, 12)

/** The two businesses the owner asked about. Reported by handle only (no names). */
export const AUDITED_BUSINESSES = ["noqat", "arab-backup"] as const

const SC_LINK = "foulad_tenant_foulad_tenant_sales_channel_sales_channel"
const CUST_LINK = "foulad_tenant_foulad_tenant_customer_customer"
const VALID_ORDER = `o.deleted_at is null and o.is_draft_order = false and o.status <> 'canceled'`
const LATEST_SUMMARY = `(select distinct on (order_id) order_id, totals from order_summary where deleted_at is null order by order_id, version desc)`
const flaggedCustomer = (alias: string) => `coalesce(${alias}.metadata->>'${TEST_IDENTITY_FLAG}', 'false') = 'true'`

async function safe<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn()
  } catch (e: any) {
    return { error: String(e?.message ?? e).slice(0, 200) }
  }
}

async function one(c: C, sql: string, bindings: any[]) {
  const { rows } = await pg(c).raw(sql, bindings)
  return rows[0] ?? null
}

export async function auditBusiness(c: C, handle: string) {
  const t = await one(c, `select id, status, mode, created_at, settings from foulad_tenant where handle = ? and deleted_at is null`, [handle])
  if (!t) return { handle, exists: false }
  const s = (typeof t.settings === "string" ? JSON.parse(t.settings) : t.settings) ?? {}
  const id = t.id
  return {
    handle, exists: true, tenant_hash: hashId(id), status: t.status, mode: t.mode,
    created_on: new Date(t.created_at).toISOString().slice(0, 10),
    flags: { test_business: s.test_business === true, demo_data: s.demo_data !== false, sedra_marketplace: s.sedra_marketplace === true, accepting_vendors: s.accepting_vendors ?? null, self_service: s.onboarding?.self_service === true },
    members: await safe(() => one(c,
      `with ${QA_CTES}
       select count(*)::int as total,
              count(*) filter (where m.actor_type = 'user')::int as people,
              count(*) filter (where m.actor_type = 'user' and m.actor_id not in (select id from qa_user))::int as people_without_test_flag,
              count(*) filter (where m.actor_type = 'user' and m.role = 'owner' and m.actor_id not in (select id from qa_user))::int as owners_without_test_flag,
              count(*) filter (where m.actor_type = 'api_client')::int as credentials,
              count(*) filter (where m.actor_type = 'api_client' and m.actor_id not in (select id from qa_client))::int as credentials_not_test
         from foulad_tenant_member m where m.tenant_id = ? and m.deleted_at is null`, [id])),
    customers: await safe(() => one(c,
      `select count(*)::int as linked,
              count(*) filter (where not ${flaggedCustomer("cu")})::int as without_test_flag,
              count(*) filter (where not ${flaggedCustomer("cu")} and cu.has_account)::int as registered_without_test_flag
         from ${CUST_LINK} l join customer cu on cu.id = l.customer_id
        where l.foulad_tenant_id = ? and l.deleted_at is null and cu.deleted_at is null`, [id])),
    orders: await safe(() => one(c,
      `select count(*)::int as valid_orders,
              count(*) filter (where cu.id is null or not ${flaggedCustomer("cu")})::int as by_customers_without_test_flag,
              count(*) filter (where coalesce((s.totals->'raw_paid_total'->>'value')::numeric, 0) > 0)::int as with_captured_payment,
              min(o.created_at)::date::text as first_on, max(o.created_at)::date::text as last_on
         from "order" o
         join ${SC_LINK} l on l.sales_channel_id = o.sales_channel_id and l.deleted_at is null
         left join ${LATEST_SUMMARY} s on s.order_id = o.id
         left join customer cu on cu.id = o.customer_id
        where ${VALID_ORDER} and l.foulad_tenant_id = ?`, [id])),
    manual_payment_records: await safe(() => one(c,
      `select count(*)::int as total, count(*) filter (where kind = 'payment')::int as payments
         from foulad_payment_record where tenant_id = ? and deleted_at is null`, [id])),
    payment_accounts: await safe(async () => {
      const { rows } = await pg(c).raw(
        `select mode, status, count(*)::int as n from foulad_merchant_payment_account where tenant_id = ? and deleted_at is null group by 1, 2`, [id])
      return { by_mode_and_status: rows, live_enabled: rows.filter((r: any) => r.mode === "live" && r.status === "enabled").reduce((n: number, r: any) => n + r.n, 0) }
    }),
    storefront: await safe(async () => {
      const w = await one(c, `select published_version, published_at from foulad_website where tenant_id = ? and deleted_at is null`, [id])
      const { rows } = await pg(c).raw(`select kind, status, count(*)::int as n from foulad_domain where tenant_id = ? and deleted_at is null group by 1, 2`, [id])
      return {
        website_published: !!w && Number(w.published_version) > 0, published_on: w?.published_at ? new Date(w.published_at).toISOString().slice(0, 10) : null,
        domains_by_kind_and_status: rows, custom_domains_active: rows.filter((r: any) => r.kind === "custom" && ["verified", "active", "provisioning"].includes(r.status)).reduce((n: number, r: any) => n + r.n, 0),
      }
    }),
  }
}

export async function auditQaSellerApplications(c: C) {
  const { rows } = await pg(c).raw(
    `with ${QA_CTES}
     select v.id, v.status,
            case when v.created_at >= now() - interval '1 day' then '<1d' when v.created_at >= now() - interval '7 days' then '1-7d'
                 when v.created_at >= now() - interval '30 days' then '7-30d' else '>30d' end as age,
            case when v.target_tenant_id is null then 'none' when v.target_tenant_id in (select id from qa_tenant) then 'test_business'
                 when exists (select 1 from foulad_tenant t where t.id = v.target_tenant_id) then 'real_business' else 'missing' end as target,
            case when v.applicant_user_id in (select id from qa_user) then 'test_identity' else 'not_flagged' end as applicant
       from foulad_vendor_application v
      where v.deleted_at is null and ${qaApplicationSql("v")}`
  )
  const group = (key: string) => rows.reduce((m: Record<string, number>, r: any) => ((m[r[key]] = (m[r[key]] ?? 0) + 1), m), {})
  const pending = rows.filter((r: any) => r.status === "pending")
  return {
    qa_total: rows.length,
    by_status: group("status"),
    would_withdraw: {
      count: pending.length,
      by_age: pending.reduce((m: Record<string, number>, r: any) => ((m[r.age] = (m[r.age] ?? 0) + 1), m), {}),
      by_target: pending.reduce((m: Record<string, number>, r: any) => ((m[r.target] = (m[r.target] ?? 0) + 1), m), {}),
      by_applicant: pending.reduce((m: Record<string, number>, r: any) => ((m[r.applicant] = (m[r.applicant] ?? 0) + 1), m), {}),
      id_hashes: pending.map((r: any) => hashId(r.id)),
    },
  }
}

/** Designated qa- handle businesses that still lack the authoritative flag (they count as production in metrics). */
export async function auditQaHandlesWithoutFlag(c: C) {
  const { rows } = await pg(c).raw(`select t.id from foulad_tenant t where t.deleted_at is null and t.handle like 'qa-%' and not ${testTenantFlagSql("t")}`)
  return { count: rows.length, tenant_hashes: rows.map((r: any) => hashId(r.id)) }
}

export async function qaMetricsAudit(c: C) {
  const businesses: any[] = []
  for (const h of AUDITED_BUSINESSES) businesses.push(await safe(() => auditBusiness(c, h)))
  return {
    businesses,
    qa_seller_applications: await safe(() => auditQaSellerApplications(c)),
    qa_handles_without_test_business_flag: await safe(() => auditQaHandlesWithoutFlag(c)),
  }
}
