import http from "node:http"
import crypto from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../src/modules/agent-governance"
import { ERP_MODULE } from "../../src/modules/erp"
import { erpBusinessId, setErpProvisioningState } from "../../src/lib/foulad/erp/business"
import { deliverDue, enqueueErpEvent, erpSyncStatus, retryFailedErpEvents, ERP_BACKOFF_BASE_MS, ERP_DELIVERY_CAPABILITY, type ErpActor, type Sender } from "../../src/lib/foulad/erp/outbox"
import { emitOrderInvoiced } from "../../src/lib/foulad/erp/emit"
import type { ErpOutcome } from "../../src/lib/foulad/erp/client"
import erpOrderInvoiced from "../../src/subscribers/erp-order-invoiced"

jest.setTimeout(240 * 1000)

/**
 * Core to ERP financial event outbox (ADR 0021) at the persistence boundary: real Postgres, real module, fake ERP
 * gateway (a stub sender, and once a loopback HTTP server that verifies the signature independently). No live
 * gateway is ever called.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME,
  env: {},
  testSuite: ({ getContainer }) => {
    describe("Core to ERP outbox", () => {
      const ON = { ...process.env, SEDRA_ERP_SYNC: "1" } as NodeJS.ProcessEnv
      const OFF = { ...process.env, SEDRA_ERP_SYNC: "" } as NodeJS.ProcessEnv
      const CFG = { url: "http://erp-gateway.invalid", keyId: "core-test", secret: "not-a-real-secret", timeoutMs: 2000 }
      const SYSTEM: ErpActor = { type: "system", id: null, correlation_id: null }
      const t: Record<string, any> = {}
      const c = () => getContainer()
      const erp = () => c().resolve(ERP_MODULE) as any

      const invoice = (orderId: string) => ({ type: "order.invoiced", event_id: `ord_${orderId}:invoiced`, order_id: orderId, date: "2026-12-04", customer_id: "cus_test", customer_name: "Test Shopper", lines: [{ sku: "SYN-WIDGET", qty: 1, price: 4.995 }] })
      const payment = (paymentId: string, orderId: string) => ({ type: "payment.captured", event_id: `pay_${paymentId}:captured`, order_id: orderId, date: "2026-12-04", amount: 5.495 })
      const enqInvoice = (tenantId: string, orderId: string, env = ON, actor = SYSTEM) =>
        enqueueErpEvent(c(), { tenantId, type: "order.invoiced", eventId: `ord_${orderId}:invoiced`, sourceId: orderId, event: invoice(orderId), actor }, env)
      const enqPayment = (tenantId: string, paymentId: string, orderId: string) =>
        enqueueErpEvent(c(), { tenantId, type: "payment.captured", eventId: `pay_${paymentId}:captured`, sourceId: paymentId, event: payment(paymentId, orderId), actor: SYSTEM }, ON)
      /** A fake gateway: records (business, event id) and answers with the given outcome. */
      const fake = (answer: (ev: any) => ErpOutcome) => {
        const calls: { business: string; event_id: string; company: string | null }[] = []
        const send: Sender = async (_cfg, business, company, ev: any) => { calls.push({ business, event_id: ev.event_id, company }); return answer(ev) }
        return { calls, send }
      }
      const applied = (ev: any): ErpOutcome => ({ kind: "applied", document: `ACC-SINV-${ev.event_id.length}`, status: 200 })
      const rows = async (filter: any = {}) => erp().listErpOutboxEvents(filter, { take: 100 })

      beforeEach(async () => {
        const tenants: any = c().resolve(TENANT_MODULE)
        const mk = async (handle: string, flagged: boolean) => {
          const r = await provisionTenant(c(), { handle, name: handle })
          if (flagged) await tenants.updateTenants({ id: r.tenant.id, settings: { ...(r.tenant.settings ?? {}), test_business: true } })
          return r
        }
        t.A = await mk("erp-synthetic-a", true)
        t.B = await mk("erp-synthetic-b", true)
        t.REAL = await mk("erp-real-merchant", false)
        // A qa- handle without the authoritative flag is NOT eligible.
        t.LOOK = await mk("qa-erp-lookalike", false)
      })

      it("flag off: nothing is written and nothing is sent", async () => {
        expect(await enqInvoice(t.A.tenant.id, "order_off", OFF)).toEqual({ status: "skipped", reason: "disabled" })
        expect(await emitOrderInvoiced(c(), "order_off", null, OFF)).toEqual({ status: "skipped", reason: "disabled" })
        const f = fake(applied)
        expect(await deliverDue(c(), { env: OFF, config: CFG, send: f.send })).toMatchObject({ skipped: "disabled", claimed: 0 })
        expect(await rows()).toHaveLength(0)
        expect(await erp().listErpBusinesses({}, { take: 10 })).toHaveLength(0)
        expect(f.calls).toHaveLength(0)
      })

      it("a business without settings.test_business is never emitted, also when it stops being one later", async () => {
        expect(await enqInvoice(t.REAL.tenant.id, "order_real")).toEqual({ status: "skipped", reason: "not_test_business" })
        expect(await enqInvoice(t.LOOK.tenant.id, "order_look")).toEqual({ status: "skipped", reason: "not_test_business" })
        expect(await rows()).toHaveLength(0)
        await enqInvoice(t.A.tenant.id, "order_unflag")
        await (c().resolve(TENANT_MODULE) as any).updateTenants({ id: t.A.tenant.id, settings: { test_business: false } })
        const f = fake(applied)
        const out = await deliverDue(c(), { env: ON, config: CFG, send: f.send })
        expect(out).toMatchObject({ claimed: 1, dead_lettered: 1 })
        expect(f.calls).toHaveLength(0)
        expect((await rows())[0]).toMatchObject({ status: "failed_permanent", last_error_reason: "not_test_business" })
      })

      it("re-emitting the same fact never adds a row, and the business mapping is written once", async () => {
        const first = await enqInvoice(t.A.tenant.id, "order_dup")
        const again = await enqInvoice(t.A.tenant.id, "order_dup")
        expect(first.status).toBe("created")
        expect(again.status).toBe("exists")
        expect(await rows({ event_id: "ord_order_dup:invoiced" })).toHaveLength(1)
        await enqInvoice(t.A.tenant.id, "order_dup2")
        const biz = await erp().listErpBusinesses({ tenant_id: t.A.tenant.id }, { take: 10 })
        expect(biz).toHaveLength(1)
        expect(biz[0]).toMatchObject({ erp_business_id: erpBusinessId(t.A.tenant.id), state: "requested" })
      })

      it("tenant isolation: each event goes out with its own business id; a row bound to another business is refused", async () => {
        await enqInvoice(t.A.tenant.id, "order_a")
        await enqInvoice(t.B.tenant.id, "order_b")
        const f = fake(applied)
        await deliverDue(c(), { env: ON, config: CFG, send: f.send })
        const idA = erpBusinessId(t.A.tenant.id), idB = erpBusinessId(t.B.tenant.id)
        expect(f.calls.sort((x, y) => x.event_id.localeCompare(y.event_id))).toEqual([
          { business: idA, event_id: "ord_order_a:invoiced", company: null },
          { business: idB, event_id: "ord_order_b:invoiced", company: null },
        ])
        // A row of business A that claims business B's id (tampering or a bug) is never sent.
        const { row } = (await enqInvoice(t.A.tenant.id, "order_swap")) as any
        await erp().updateErpOutboxEvents({ id: row.id, erp_business_id: idB })
        const g = fake(applied)
        const out = await deliverDue(c(), { env: ON, config: CFG, send: g.send })
        expect(out).toMatchObject({ claimed: 1, dead_lettered: 1 })
        expect(g.calls).toHaveLength(0)
        expect(await erp().retrieveErpOutboxEvent(row.id)).toMatchObject({ status: "failed_permanent", last_error_reason: "business_mismatch" })
      })

      it("marks a row applied only with the ERP document name, and the business ready", async () => {
        await enqInvoice(t.A.tenant.id, "order_ok")
        await deliverDue(c(), { env: ON, config: CFG, send: fake(() => ({ kind: "applied", document: "ACC-SINV-2026-00001", status: 200 })).send })
        expect((await rows())[0]).toMatchObject({ status: "applied", erp_document: "ACC-SINV-2026-00001", last_http_status: 200, attempts: 1 })
        expect((await erp().listErpBusinesses({ tenant_id: t.A.tenant.id }))[0].state).toBe("ready")
      })

      it("ERP unavailable: the row stays pending with exponential backoff and is retried when due", async () => {
        await enqInvoice(t.A.tenant.id, "order_retry")
        const down = fake(() => ({ kind: "retryable", reason: "http_503", status: 503 }))
        const t0 = new Date()
        await deliverDue(c(), { env: ON, config: CFG, send: down.send, now: t0, rand: () => 0 })
        let r = (await rows())[0]
        expect(r).toMatchObject({ status: "pending", attempts: 1, last_error_reason: "http_503", last_http_status: 503 })
        expect(new Date(r.next_attempt_at).getTime()).toBe(t0.getTime() + ERP_BACKOFF_BASE_MS)
        // Not due yet: nothing is claimed.
        expect((await deliverDue(c(), { env: ON, config: CFG, send: down.send, now: new Date(t0.getTime() + 10_000) })).claimed).toBe(0)
        const t1 = new Date(t0.getTime() + ERP_BACKOFF_BASE_MS + 1000)
        await deliverDue(c(), { env: ON, config: CFG, send: down.send, now: t1, rand: () => 0 })
        r = (await rows())[0]
        expect(r).toMatchObject({ status: "pending", attempts: 2 })
        expect(new Date(r.next_attempt_at).getTime()).toBe(t1.getTime() + 2 * ERP_BACKOFF_BASE_MS)
        expect(down.calls).toHaveLength(2)
        // The ERP comes back: the same event id is applied once.
        await deliverDue(c(), { env: ON, config: CFG, send: fake(applied).send, now: new Date(t1.getTime() + 3 * ERP_BACKOFF_BASE_MS) })
        expect((await rows())[0]).toMatchObject({ status: "applied", attempts: 3 })
      })

      it("a business without an ERP site waits (not a dead letter)", async () => {
        await enqInvoice(t.A.tenant.id, "order_nosite")
        const out = await deliverDue(c(), { env: ON, config: CFG, send: fake(() => ({ kind: "not_provisioned", reason: "erp_site_missing", status: 403 })).send })
        expect(out).toMatchObject({ waiting_provisioning: 1, dead_lettered: 0 })
        expect((await rows())[0]).toMatchObject({ status: "pending", last_error_reason: "erp_site_missing" })
        expect((await erp().listErpBusinesses({ tenant_id: t.A.tenant.id }))[0].state).toBe("requested")
      })

      it("a permanent refusal moves to the dead letter, keeps the actor and appears in the failed-operations audit", async () => {
        const actor = { type: "user" as const, id: "user_erp_actor", correlation_id: "corr_erp_1" }
        await enqInvoice(t.A.tenant.id, "order_bad", ON, actor)
        await deliverDue(c(), { env: ON, config: CFG, send: fake(() => ({ kind: "permanent", reason: "http_417:ValidationError", status: 417 })).send })
        const r = (await rows())[0]
        expect(r).toMatchObject({ status: "failed_permanent", last_error_reason: "http_417:ValidationError", actor_type: "user", actor_id: "user_erp_actor", correlation_id: "corr_erp_1" })
        const gov: any = c().resolve(AGENT_GOVERNANCE_MODULE)
        const audit = await gov.listAuditLogs({ tenant_id: t.A.tenant.id, status: ["failed", "denied"] }, { take: 10 })
        expect(audit).toHaveLength(1)
        expect(audit[0]).toMatchObject({ capability: ERP_DELIVERY_CAPABILITY, actor_type: "user", actor_id: "user_erp_actor", request_id: "corr_erp_1", error: "http_417:ValidationError" })
        expect(JSON.stringify(audit[0])).not.toContain("Test Shopper")
        // Nothing for business B.
        expect(await gov.listAuditLogs({ tenant_id: t.B.tenant.id, status: ["failed"] }, { take: 10 })).toHaveLength(0)

        const status = await erpSyncStatus(c(), t.A.tenant.id, ON)
        expect(status).toMatchObject({ enabled: true, provisioning: { state: "requested" }, outbox: { failed_permanent: 1, dead_letter: 1, pending: 0 }, last_error: { reason: "http_417:ValidationError" } })
        expect((await erpSyncStatus(c(), t.B.tenant.id, ON)).provisioning.state).toBe("none")

        expect(await retryFailedErpEvents(c(), t.B.tenant.id)).toMatchObject({ requeued: 0 })
        expect(await retryFailedErpEvents(c(), t.A.tenant.id)).toMatchObject({ requeued: 1, event_ids: ["ord_order_bad:invoiced"] })
        expect((await rows())[0]).toMatchObject({ status: "pending", attempts: 0 })
      })

      it("a payment is delivered only after its order's invoice is applied", async () => {
        await enqPayment(t.A.tenant.id, "pay_x", "order_x")
        expect((await deliverDue(c(), { env: ON, config: CFG, send: fake(applied).send })).claimed).toBe(0)
        await enqInvoice(t.A.tenant.id, "order_x")
        const f = fake(applied)
        await deliverDue(c(), { env: ON, config: CFG, send: f.send })
        await deliverDue(c(), { env: ON, config: CFG, send: f.send })
        expect(f.calls.map((x) => x.event_id)).toEqual(["ord_order_x:invoiced", "pay_pay_x:captured"])
      })

      it("re-sends a row whose lease expired (crash after sending) and never sends for a suspended business", async () => {
        const { row } = (await enqInvoice(t.A.tenant.id, "order_lease")) as any
        await erp().updateErpOutboxEvents({ id: row.id, status: "sent", attempts: 1, next_attempt_at: new Date(Date.now() - 1000) })
        const f = fake(applied)
        expect((await deliverDue(c(), { env: ON, config: CFG, send: f.send })).applied).toBe(1)
        await enqInvoice(t.B.tenant.id, "order_susp")
        await setErpProvisioningState(c(), t.B.tenant.id, "suspended")
        expect((await deliverDue(c(), { env: ON, config: CFG, send: f.send })).claimed).toBe(0)
        await setErpProvisioningState(c(), t.B.tenant.id, "ready", { company: "Synthetic B W.L.L." })
        await deliverDue(c(), { env: ON, config: CFG, send: f.send })
        expect(f.calls.find((x) => x.event_id === "ord_order_susp:invoiced")).toMatchObject({ company: "Synthetic B W.L.L." })
      })

      it("end to end over HTTP: the loopback gateway verifies the signature like the Python gateway", async () => {
        const seen: any[] = []
        const server = http.createServer((req, res) => {
          const chunks: Buffer[] = []
          req.on("data", (d) => chunks.push(d))
          req.on("end", () => {
            const body = Buffer.concat(chunks)
            const h = (n: string) => String(req.headers[n.toLowerCase()] ?? "")
            const sts = [req.method, req.url, h("X-Sedra-Business"), h("X-Sedra-Timestamp"), h("X-Sedra-Nonce"), crypto.createHash("sha256").update(body).digest("hex")].join("\n")
            const want = crypto.createHmac("sha256", CFG.secret).update(sts).digest("hex")
            const ok = h("X-Sedra-Key-Id") === CFG.keyId && h("X-Sedra-Signature") === want && Math.abs(Date.now() / 1000 - Number(h("X-Sedra-Timestamp"))) <= 120
            seen.push({ ok, business: h("X-Sedra-Business"), body: JSON.parse(body.toString("utf8")), nonce: h("X-Sedra-Nonce") })
            res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" })
            res.end(ok ? '{"message":"ACC-SINV-HTTP-1"}' : '{"error":"unauthorized"}')
          })
        })
        await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
        try {
          const port = (server.address() as any).port
          await enqInvoice(t.A.tenant.id, "order_http")
          await deliverDue(c(), { env: ON, config: { ...CFG, url: `http://127.0.0.1:${port}` } })
          expect(seen).toHaveLength(1)
          expect(seen[0]).toMatchObject({ ok: true, business: erpBusinessId(t.A.tenant.id), body: { company: null, ev: invoice("order_http") } })
          expect(seen[0].nonce).toMatch(/^[0-9a-f]{32}$/)
          expect((await rows())[0]).toMatchObject({ status: "applied", erp_document: "ACC-SINV-HTTP-1" })
        } finally {
          server.close()
        }
      })

      it("emits order.invoiced from a real order through the subscriber, with the actor from the order", async () => {
        const prev = process.env.SEDRA_ERP_SYNC
        process.env.SEDRA_ERP_SYNC = "1"
        try {
          const { result: order } = await createOrderWorkflow(c()).run({
            input: {
              region_id: t.A.region_id, sales_channel_id: t.A.sales_channel_id, currency_code: "bhd", status: "pending", email: "shopper@example.com",
              items: [{ title: "Synthetic widget", quantity: 2, unit_price: 4.995 }],
              metadata: { created_by: "user:user_erp_staff" },
            } as any,
          })
          await erpOrderInvoiced({ event: { name: "order.placed", data: { id: (order as any).id } }, container: c() } as any)
          await erpOrderInvoiced({ event: { name: "order.completed", data: { id: (order as any).id } }, container: c() } as any)
          const list = await rows({ tenant_id: t.A.tenant.id })
          expect(list).toHaveLength(1)
          const r = list[0]
          expect(r).toMatchObject({ event_id: `ord_${(order as any).id}:invoiced`, type: "order.invoiced", status: "pending", actor_type: "user", actor_id: "user_erp_staff", erp_business_id: erpBusinessId(t.A.tenant.id) })
          expect(r.payload.lines).toHaveLength(1)
          expect(r.payload.lines[0]).toMatchObject({ qty: 2, price: 4.995 })
          // Medusa links the order to a customer by its email: the Core customer id is the ERP party key.
          expect(r.payload.customer_id).toMatch(/^cus_/)
          expect(r.payload.walkin_key).toBeUndefined()
          expect(JSON.stringify(r.payload)).not.toContain("shopper@example.com")
          // The same order on a real merchant's channel writes nothing.
          const { result: realOrder } = await createOrderWorkflow(c()).run({
            input: { region_id: t.REAL.region_id, sales_channel_id: t.REAL.sales_channel_id, currency_code: "bhd", status: "pending", items: [{ title: "x", quantity: 1, unit_price: 1 }] } as any,
          })
          await erpOrderInvoiced({ event: { name: "order.placed", data: { id: (realOrder as any).id } }, container: c() } as any)
          expect(await rows({ tenant_id: t.REAL.tenant.id })).toHaveLength(0)
        } finally {
          if (prev === undefined) delete process.env.SEDRA_ERP_SYNC
          else process.env.SEDRA_ERP_SYNC = prev
        }
      })
    })
  },
})
