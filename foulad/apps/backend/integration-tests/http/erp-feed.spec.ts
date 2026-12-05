import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../src/modules/agent-governance"
import { ERP_MODULE } from "../../src/modules/erp"
import { erpBusinessId, ensureErpBusiness, setErpProvisioningState } from "../../src/lib/foulad/erp/business"
import { erpSyncStatus } from "../../src/lib/foulad/erp/outbox"
import { ERP_FEED_CAPABILITY, pullErpFeed, pullErpFeeds } from "../../src/lib/foulad/erp/feed"
import type { FeedPage } from "../../src/lib/foulad/erp/client"

jest.setTimeout(240 * 1000)

/**
 * ERP to Core feed (contract erp-core-v1, "ERP-to-Core event feed") at the persistence boundary: real Postgres and module,
 * a fake gateway page source. No live gateway is ever called.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME,
  env: {},
  testSuite: ({ getContainer }) => {
    describe("ERP to Core feed", () => {
      const ON = { ...process.env, SEDRA_ERP_SYNC: "1" } as NodeJS.ProcessEnv
      const OFF = { ...process.env, SEDRA_ERP_SYNC: "" } as NodeJS.ProcessEnv
      const CFG = { url: "http://erp-gateway.invalid", keyId: "core-test", secret: "not-a-real-secret", timeoutMs: 2000 }
      const t: Record<string, any> = {}
      const c = () => getContainer()
      const erp = () => c().resolve(ERP_MODULE) as any
      const inbound = async (tenantId: string) => (await erp().listErpInboundEvents({ tenant_id: tenantId }, { take: 200, order: { event_id: "ASC" } }))
      const biz = async (tenantId: string) => (await erp().listErpBusinesses({ tenant_id: tenantId }, { take: 1 }))[0]

      const ev = (tenantId: string, n: number, extra: any = {}) => ({
        event_id: `erp:invoice:ACC-SINV-${n}:v1`, origin: "erp", business_id: erpBusinessId(tenantId), entity_type: "Sales Invoice", entity_id: `ACC-SINV-${n}`,
        entity_version: 1, type: "invoice.issued", correlation_id: null, causation_id: null, actor_id: "erp-user", timestamp: "2026-12-05T08:00:00Z",
        data: { document: `ACC-SINV-${n}`, grand_total: 5.5, currency: "BHD" }, ...extra,
      })
      /** A fake feed: pages keyed by the cursor asked for (null = from the start); records each request. */
      const feed = (pages: Record<string, FeedPage>) => {
        const asked: { business: string; after: string | null }[] = []
        const fetchPage = async (_cfg: any, business: string, after: string | null): Promise<FeedPage> => {
          asked.push({ business, after })
          return pages[after ?? "START"] ?? { kind: "ok", events: [], next: null, has_more: false }
        }
        return { asked, fetchPage }
      }

      beforeEach(async () => {
        const tenants: any = c().resolve(TENANT_MODULE)
        const mk = async (handle: string, flagged: boolean) => {
          const r = await provisionTenant(c(), { handle, name: handle })
          if (flagged) await tenants.updateTenants({ id: r.tenant.id, settings: { ...(r.tenant.settings ?? {}), test_business: true } })
          await ensureErpBusiness(c(), r.tenant.id)
          await setErpProvisioningState(c(), r.tenant.id, "ready")
          return r.tenant
        }
        t.A = await mk("erp-feed-a", true)
        t.B = await mk("erp-feed-b", true)
        t.REAL = await mk("erp-feed-real", false)
      })

      it("is gated: flag off, gateway not configured, a real business, a business not ready", async () => {
        const f = feed({})
        expect(await pullErpFeed(c(), t.A.id, { env: OFF, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ skipped: "disabled" })
        expect(await pullErpFeed(c(), t.A.id, { env: ON, config: null, fetchPage: f.fetchPage })).toMatchObject({ skipped: "not_configured" })
        expect(await pullErpFeed(c(), t.REAL.id, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ skipped: "not_test_business" })
        await setErpProvisioningState(c(), t.B.id, "suspended")
        expect(await pullErpFeed(c(), t.B.id, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ skipped: "not_ready" })
        expect(f.asked).toEqual([])
      })

      it("applies pages in order, stores the cursor with its page, and a replay adds nothing", async () => {
        const A = t.A.id
        const f = feed({
          START: { kind: "ok", events: [ev(A, 1), ev(A, 2)], next: "c1", has_more: true },
          c1: { kind: "ok", events: [ev(A, 3, { type: "credit_note.issued", event_id: "erp:credit_note:ACC-SINV-3:v1", entity_type: "Sales Invoice" })], next: "c2", has_more: false },
        })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ pages: 2, applied: 3, ignored_stale: 0, duplicate: 0 })
        expect(f.asked).toEqual([{ business: erpBusinessId(A), after: null }, { business: erpBusinessId(A), after: "c1" }])
        expect((await biz(A)).feed_cursor).toBe("c2")
        expect((await inbound(A)).map((r: any) => [r.event_id, r.status])).toEqual([
          ["erp:credit_note:ACC-SINV-3:v1", "applied"], ["erp:invoice:ACC-SINV-1:v1", "applied"], ["erp:invoice:ACC-SINV-2:v1", "applied"],
        ])
        // Replay from the start (an older cursor): the same ids come back and nothing is added.
        await erp().updateErpBusinesses({ id: (await biz(A)).id, feed_cursor: null })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ applied: 0, duplicate: 3 })
        expect(await inbound(A)).toHaveLength(3)
        // Business B never sees A's rows.
        expect(await inbound(t.B.id)).toEqual([])
        const status = await erpSyncStatus(c(), A, ON)
        expect(status.inbound).toMatchObject({ applied: 3, ignored_stale: 0, by_type: { "invoice.issued": 2, "credit_note.issued": 1 }, last_error_reason: null })
      })

      it("two businesses with the same ERP document name each keep their own document (ids are per site)", async () => {
        // Each business is its own ERPNext site with its own naming series: the same event id is a different document.
        const a = feed({ START: { kind: "ok", events: [ev(t.A.id, 1)], next: "a1", has_more: false } })
        const b = feed({ START: { kind: "ok", events: [ev(t.B.id, 1, { data: { document: "ACC-SINV-1", grand_total: 9.25, currency: "BHD" } })], next: "b1", has_more: false } })
        expect(await pullErpFeed(c(), t.A.id, { env: ON, config: CFG, fetchPage: a.fetchPage })).toMatchObject({ applied: 1, duplicate: 0 })
        expect(await pullErpFeed(c(), t.B.id, { env: ON, config: CFG, fetchPage: b.fetchPage })).toMatchObject({ applied: 1, duplicate: 0 })
        const [ra] = await inbound(t.A.id)
        const [rb] = await inbound(t.B.id)
        expect([ra.event_id, rb.event_id]).toEqual(["erp:invoice:ACC-SINV-1:v1", "erp:invoice:ACC-SINV-1:v1"])
        expect([ra.data.grand_total, rb.data.grand_total]).toEqual([5.5, 9.25])
        expect([ra.erp_business_id, rb.erp_business_id]).toEqual([erpBusinessId(t.A.id), erpBusinessId(t.B.id)])
        // A replay in either business is still deduplicated within that business.
        expect(await pullErpFeed(c(), t.B.id, { env: ON, config: CFG, fetchPage: async () => ({ kind: "ok", events: [ev(t.B.id, 1)], next: "b2", has_more: false }) })).toMatchObject({ applied: 0, duplicate: 1 })
      })

      it("an entity version Core already holds is kept as ignored_stale, never applied", async () => {
        const A = t.A.id
        const v2 = ev(A, 7, { event_id: "erp:invoice:ACC-SINV-7:v2", entity_version: 2 })
        const v1 = ev(A, 7)
        const f = feed({ START: { kind: "ok", events: [v2, v1], next: "c1", has_more: false } })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ applied: 1, ignored_stale: 1 })
        expect((await inbound(A)).map((r: any) => [r.event_id, r.status])).toEqual([["erp:invoice:ACC-SINV-7:v1", "ignored_stale"], ["erp:invoice:ACC-SINV-7:v2", "applied"]])
      })

      it("fails closed: a foreign business id or a malformed event refuses the whole page and keeps the cursor", async () => {
        const A = t.A.id
        await erp().updateErpBusinesses({ id: (await biz(A)).id, feed_cursor: "c0" })
        const foreign = feed({ c0: { kind: "ok", events: [ev(A, 1), ev(t.B.id, 2)], next: "c1", has_more: false } })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: foreign.fetchPage })).toMatchObject({ refused: "feed_contract:business_id", applied: 0 })
        expect(await inbound(A)).toEqual([])
        expect(await biz(A)).toMatchObject({ feed_cursor: "c0", feed_error_reason: "feed_contract:business_id" })
        for (const [bad, field] of [[{ origin: "core" }, "origin"], [{ type: "stock.adjusted" }, "type"], [{ entity_version: 0 }, "entity_version"], [{ data: "x" }, "data"], [{ data: { blob: "x".repeat(70 * 1024) } }, "data_size"]] as const) {
          const f = feed({ c0: { kind: "ok", events: [ev(A, 9, bad)], next: "c1", has_more: false } })
          expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: f.fetchPage })).toMatchObject({ refused: `feed_contract:${field}` })
        }
        const down = feed({ c0: { kind: "retryable", reason: "http_503", status: 503 } })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: down.fetchPage })).toMatchObject({ refused: "feed_http_503" })
        expect(await inbound(A)).toEqual([])
        expect((await biz(A)).feed_cursor).toBe("c0")
        const gov: any = c().resolve(AGENT_GOVERNANCE_MODULE)
        const audits = await gov.listAuditLogs({ capability: ERP_FEED_CAPABILITY, tenant_id: A }, { take: 50 })
        expect(audits.length).toBe(7)
        // Ids and reasons only, never the document content.
        expect(JSON.stringify(audits)).not.toMatch(/grand_total|blob/)
        // The next good pull from the kept cursor succeeds and clears the error.
        const ok = feed({ c0: { kind: "ok", events: [ev(A, 1)], next: "c1", has_more: false } })
        expect(await pullErpFeed(c(), A, { env: ON, config: CFG, fetchPage: ok.fetchPage })).toMatchObject({ applied: 1 })
        expect(await biz(A)).toMatchObject({ feed_cursor: "c1", feed_error_reason: null })
      })

      it("pulls every ready test business; one failure never stops the others", async () => {
        const fetchPage = async (_cfg: any, business: string): Promise<FeedPage> =>
          business === erpBusinessId(t.A.id) ? { kind: "permanent", reason: "http_422", status: 422 } : { kind: "ok", events: [ev(t.B.id, 5)], next: "b1", has_more: false }
        const r = await pullErpFeeds(c(), { env: ON, config: CFG, fetchPage })
        expect(r).toMatchObject({ applied: 1, refused: 1 })
        expect(await inbound(t.B.id)).toHaveLength(1)
        expect(await inbound(t.REAL.id)).toEqual([])
      })
    })
  },
})
