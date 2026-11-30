import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { createUsersWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { generateSecret } from "../../src/lib/foulad/keys"
import { ALL_SCOPES } from "../../src/lib/foulad/authz"
import { issueSession } from "../../src/lib/foulad/app-auth"
import { issueApiClient } from "../../src/lib/foulad/api-clients"
import { QA_SESSION_PROVIDER } from "../../src/lib/foulad/qa-auth"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../src/modules/agent-governance"
import { APP_ACCESS_MODULE } from "../../src/modules/app-access"
import qaMetricsAuditScript from "../../src/migration-scripts/qa-metrics-audit"

jest.setTimeout(240 * 1000)

/**
 * Regression: QA activity must never contaminate production business metrics (super-admin overview, waiting list).
 * Classification uses authoritative flags only. Names are deliberately misleading here: a business with a "qa-"
 * handle that is NOT flagged is production; a person with a reserved test email who is NOT flagged is production; a
 * flagged person with an ordinary-looking email is QA.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("Production vs QA metrics", () => {
      const ctx: Record<string, any> = {}
      const H = (token: string) => ({ headers: { authorization: `Bearer ${token}` }, validateStatus: () => true })

      async function user(email: string) {
        const { result } = await createUsersWorkflow(getContainer()).run({ input: { users: [{ email }] } as any })
        return result[0].id as string
      }
      async function credential(name: string, seats: { tenant_id: string; role: string }[], testIdentity = false) {
        const svc: any = getContainer().resolve(TENANT_MODULE)
        const s = generateSecret("fos_ai")
        const c = await svc.createApiClients({ name, key_prefix: s.prefix, key_hash: s.hash, scopes: { scopes: ALL_SCOPES }, test_identity: testIdentity })
        if (seats.length) await svc.createTenantMembers(seats.map((x) => ({ ...x, actor_type: "api_client", actor_id: c.id })))
        return { id: c.id, token: s.token }
      }

      beforeEach(async () => {
        const c = getContainer()
        const tenants: any = c.resolve(TENANT_MODULE)
        const gov: any = c.resolve(AGENT_GOVERNANCE_MODULE)
        const access: any = c.resolve(APP_ACCESS_MODULE)
        const real = (await provisionTenant(c, { handle: "realco", name: "Real Co" })).tenant
        // A qa- handle WITHOUT the flag: production (naming is never used for metrics).
        const lookalike = (await provisionTenant(c, { handle: "qa-lookalike", name: "Lookalike" })).tenant
        // A flagged test business with an ordinary handle: QA.
        const flagged = (await provisionTenant(c, { handle: "plainshop", name: "Plain Shop" })).tenant
        await tenants.updateTenants({ id: flagged.id, settings: { ...(flagged.settings ?? {}), test_business: true } })
        const market = (await provisionTenant(c, { handle: "testmarket", name: "Test Market" })).tenant
        await tenants.updateTenants({ id: market.id, mode: "marketplace", settings: { ...(market.settings ?? {}), test_business: true, accepting_vendors: true } })
        Object.assign(ctx, { real, lookalike, flagged, market })

        const adminId = await user("ops-admin@realco.bh")
        await tenants.createPlatformAdmins({ user_id: adminId })
        ctx.admin = (await issueSession(c, adminId, "email")).access_token

        // QA identity: flagged when its QA session is issued (ordinary-looking email on purpose).
        ctx.qaUser = await user("alex@realco-partner.bh")
        await tenants.createTenantMembers({ tenant_id: flagged.id, actor_type: "user", actor_id: ctx.qaUser, role: "owner" })
        ctx.qaSession = (await issueSession(c, ctx.qaUser, QA_SESSION_PROVIDER)).access_token
        // A real person whose email LOOKS like a test address, never flagged: production.
        ctx.realUser = await user("qa-tester@example.com")

        // API credentials: real (seat on realco), QA by seats (only on the flagged business), QA by its own flag.
        ctx.realCred = await credential("real-agent", [{ tenant_id: real.id, role: "viewer" }])
        ctx.qaSeatCred = await credential("qa-by-seats", [{ tenant_id: flagged.id, role: "manager" }])
        ctx.qaFlagCred = await credential("qa-by-flag", [{ tenant_id: real.id, role: "viewer" }], true)

        // Real HTTP traffic through the governed pipeline:
        // - real credential denied on a business it cannot see (tenant_id null) -> production security refusal;
        // - QA-by-seats credential denied the same way (tenant_id null)        -> QA, classified by the actor;
        // - QA-by-flag credential lacking the role on the REAL business         -> QA, classified by the actor;
        // - QA session (confined) refused on the real business, channel app.qa  -> QA.
        const agent = (token: string, cap: string, tenant: string, input: any = {}) => api.post(`/foulad/agent/invoke/${cap}`, { tenant, input, idempotency_key: `it-${Math.random().toString(36).slice(2, 12)}` }, H(token))
        expect((await agent(ctx.realCred.token, "catalog.products.search", "lookalike-missing")).status).toBe(403)
        expect((await agent(ctx.qaSeatCred.token, "catalog.products.search", "realco")).status).toBe(403)
        expect((await agent(ctx.qaFlagCred.token, "catalog.products.create", "realco", { title: "x" })).status).toBe(403)
        expect((await api.post(`/sedra/app/invoke/catalog.products.search`, { tenant: "realco", input: {} }, H(ctx.qaSession))).status).toBe(403)

        // Recorded outcomes on businesses and without a business (append-only audit rows, as the pipeline writes them).
        const row = (o: any) => ({ actor_type: "user", actor_id: adminId, tenant_id: real.id, capability: "orders.get", action_class: "read", channel: "app", ...o })
        await gov.createAuditLogs([
          row({ status: "failed", error: "internal: Operation failed" }), // production server error
          row({ status: "failed", error: "not_found: Order not found" }), // production application failure
          row({ status: "failed", error: "conflict: Already fulfilled", action_class: "write" }), // production application failure
          row({ status: "denied", error: "invalid_input: Input failed validation" }), // production client validation
          row({ status: "denied", error: "not_found: Unknown capability \"x\"" }), // production client validation
          row({ status: "denied", error: "forbidden: Missing scope orders:write" }), // production security refusal
          row({ status: "denied", error: "rate_limited: Rate limit exceeded" }), // production security refusal
          row({ status: "denied", error: null, action_class: "sensitive", channel: "admin" }), // production approval rejection
          row({ status: "failed", error: "unavailable: Provider down", tenant_id: lookalike.id }), // production (qa- handle, no flag)
          row({ status: "failed", error: "internal: boom", actor_id: ctx.realUser, tenant_id: null }), // production (no business; real person)
          row({ status: "success" }), // not a problem
          row({ status: "failed", error: "internal: boom", tenant_id: flagged.id }), // QA: test business
          row({ status: "failed", error: "internal: boom", actor_id: ctx.qaUser, tenant_id: null }), // QA: flagged person, no business
          row({ status: "denied", error: "invalid_input: bad", channel: "mcp.qa", actor_id: "anything", tenant_id: null }), // QA: .qa channel
        ])

        // Approvals.
        const apr = (o: any) => ({ tenant_id: real.id, capability: "catalog.products.delete", input: {}, requested_by_type: "api_client", requested_by_id: ctx.realCred.id, expires_at: new Date(Date.now() + 864e5), ...o })
        await gov.createApprovalRequests([
          apr({}), // production
          apr({ tenant_id: lookalike.id }), // production (qa- handle, no flag)
          apr({ tenant_id: flagged.id }), // QA: test business
          apr({ requested_by_type: "user.qa", requested_by_id: ctx.qaUser }), // QA: made by a QA session
          apr({ requested_by_type: "api_client", requested_by_id: ctx.qaFlagCred.id }), // QA: flagged credential on a real business
          apr({ status: "rejected" }), // not pending
        ])

        // Seller applications.
        const app = (o: any) => ({ kind: "own_store", business_name: "Shop", status: "pending", ...o })
        const [realApp, , , withdrawn] = await access.createVendorApplications([
          app({ applicant_user_id: ctx.realUser, applicant_email: "qa-tester@example.com" }), // production (reserved-looking email, not flagged)
          app({ applicant_user_id: ctx.qaUser }), // QA: flagged applicant
          app({ applicant_user_id: adminId, kind: "marketplace_vendor", target_tenant_id: market.id }), // QA: test marketplace
          app({ applicant_user_id: adminId, status: "withdrawn" }), // not pending
        ])
        Object.assign(ctx, { realApp, withdrawn })
      })

      const overview = async (q = "") => {
        const r = await api.get(`/sedra/app/admin/overview${q}`, H(ctx.admin))
        expect(r.status).toBe(200)
        return r.data
      }

      it("separates server errors, application failures, validation, security refusals and QA (default: production only)", async () => {
        const o = await overview()
        expect(o.test_data_included).toBe(false)
        expect(o.problems_24h.production).toEqual({ server_errors: 3, application_failures: 2, client_validation: 2, security_refusals: 3, approval_rejections: 1, total: 11 })
        expect(o.problems_24h.qa).toEqual({ server_errors: 2, application_failures: 0, client_validation: 1, security_refusals: 3, approval_rejections: 0, total: 6 })
        expect(o.problems_24h.headline).toMatchObject({ count: 5, includes: ["server_errors", "application_failures"] })
        expect(o.problems_24h.server_errors).toBe(3)
        expect(o.problems_24h.total).toBe(11)
        // Existing field kept, production only.
        expect(o.operations_24h.failed_or_denied).toBe(11)
        expect(o.operations_24h.by_channel_and_status.some((r: any) => /\.qa$/.test(r.channel))).toBe(false)
        expect(o.qa_activity.problems_24h.total).toBe(6)
        expect(o.recent_activity.every((a: any) => a.is_test === false)).toBe(true)
        expect(o.recent_activity.some((a: any) => a.tenant_id === ctx.flagged.id)).toBe(false)
      })

      it("excludes QA approvals and seller applications by default and counts them under QA", async () => {
        const o = await overview()
        expect(o.approvals).toMatchObject({ pending: 2, production_pending: 2, qa_pending: 3, production_actionable: 2 })
        expect(o.waiting_list).toMatchObject({ pending: 1, production_pending: 1, qa_pending: 2 })
        expect(o.qa_activity).toMatchObject({ approvals_pending: 3, seller_applications_pending: 2 })

        const me = (await api.get("/sedra/app/me", H(ctx.admin))).data
        expect(me.pending_approvals).toBe(2)
        expect(me.pending_applications).toBe(1)

        const list = (await api.get("/sedra/app/admin/applications", H(ctx.admin))).data
        expect(list.applications.map((a: any) => a.id)).toEqual([ctx.realApp.id])
        expect(list.excluded_test_applications).toBe(2)
        const all = (await api.get("/sedra/app/admin/applications?include_test=1", H(ctx.admin))).data
        expect(all.applications).toHaveLength(3)
        expect(all.applications.filter((a: any) => a.is_test)).toHaveLength(2)
      })

      it("include_test=1 adds QA activity back", async () => {
        const o = await overview("?include_test=1")
        expect(o.test_data_included).toBe(true)
        expect(o.problems_24h.total).toBe(17)
        expect(o.problems_24h.security_refusals).toBe(6)
        expect(o.problems_24h.headline.count).toBe(5 + 2)
        expect(o.approvals.pending).toBe(5)
        expect(o.waiting_list.pending).toBe(3)
        expect(o.operations_24h.failed_or_denied).toBe(17)
      })

      it("a genuine real-business error, approval and application are always counted; withdrawal removes the application", async () => {
        const gov: any = getContainer().resolve(AGENT_GOVERNANCE_MODULE)
        const before = await overview()
        await gov.createAuditLogs({ actor_type: "api_client", actor_id: ctx.realCred.id, tenant_id: ctx.real.id, capability: "orders.list", action_class: "read", status: "failed", error: "internal: Operation failed", channel: "mcp" })
        const after = await overview()
        expect(after.problems_24h.production.server_errors).toBe(before.problems_24h.production.server_errors + 1)
        expect(after.problems_24h.headline.count).toBe(before.problems_24h.headline.count + 1)

        // The applicant withdraws through the customer-side endpoint: status withdrawn, nothing deleted.
        const applicantSession = (await issueSession(getContainer(), ctx.realUser, "email")).access_token
        const w = await api.post(`/sedra/app/applications/${ctx.realApp.id}/withdraw`, {}, H(applicantSession))
        expect(w.status).toBe(200)
        expect(w.data.status).toBe("withdrawn")
        expect((await overview()).waiting_list.production_pending).toBe(0)
        const [still] = await (getContainer().resolve(APP_ACCESS_MODULE) as any).listVendorApplications({ id: ctx.realApp.id })
        expect(still.status).toBe("withdrawn")
      })

      it("QA sessions flag the person; credentials issued by test identities or on test businesses only carry the flag", async () => {
        const c = getContainer()
        const [u] = await (c.resolve(Modules.USER) as any).listUsers({ id: ctx.qaUser })
        expect(u.metadata?.sedra_qa_identity).toBe(true)
        const [r] = await (c.resolve(Modules.USER) as any).listUsers({ id: ctx.realUser })
        expect(r.metadata?.sedra_qa_identity).not.toBe(true)

        const tenants: any = c.resolve(TENANT_MODULE)
        const qaIssued = await issueApiClient(c, { type: "user", id: ctx.qaUser, scopes: "*", platformAdmin: false, memberships: { [ctx.flagged.id]: "owner" } } as any, { name: "qa", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: ctx.flagged.id, role: "viewer" }], expires_in_days: 1 })
        const realIssued = await issueApiClient(c, { type: "user", id: ctx.realUser, scopes: "*", platformAdmin: false, memberships: { [ctx.real.id]: "owner" } } as any, { name: "real", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: ctx.real.id, role: "viewer" }], expires_in_days: 1 })
        const [qa] = await tenants.listApiClients({ id: qaIssued.api_client.id })
        const [real] = await tenants.listApiClients({ id: realIssued.api_client.id })
        expect(qa.test_identity).toBe(true)
        expect(real.test_identity).toBe(false)
      })

      it("a flag never hides a genuine fault on a real business; unflagging a test business brings it back", async () => {
        const c = getContainer()
        const gov: any = c.resolve(AGENT_GOVERNANCE_MODULE)
        const before = (await overview()).problems_24h
        // Credential stored as a test identity, server error on a REAL business: production (a flag never hides it).
        await gov.createAuditLogs({ actor_type: "api_client", actor_id: ctx.qaFlagCred.id, tenant_id: ctx.real.id, capability: "orders.list", action_class: "read", status: "failed", error: "internal: Operation failed", channel: "mcp" })
        // Credential that is QA only by its seats, server error on its (still flagged) test business: QA.
        await gov.createAuditLogs({ actor_type: "api_client", actor_id: ctx.qaSeatCred.id, tenant_id: ctx.flagged.id, capability: "orders.list", action_class: "read", status: "failed", error: "conflict: Already fulfilled", channel: "mcp" })
        let o = (await overview()).problems_24h
        expect(o.production.server_errors).toBe(before.production.server_errors + 1)
        expect(o.qa.application_failures).toBe(before.qa.application_failures + 1)

        // The test business is later unflagged: its rows, and its credential's rows, are production again.
        const tenants: any = c.resolve(TENANT_MODULE)
        const [t] = await tenants.listTenants({ id: ctx.flagged.id })
        await tenants.updateTenants({ id: t.id, settings: { ...(t.settings ?? {}), test_business: false } })
        o = (await overview()).problems_24h
        expect(o.production.application_failures).toBe(before.production.application_failures + 1)
        expect(o.production.server_errors).toBe(before.production.server_errors + 1 + 1) // + the earlier internal row on that business
        expect(o.qa.application_failures).toBe(0)

        // A credential issued later by a real owner on test businesses only is NOT stored as a test identity.
        await tenants.updateTenants({ id: t.id, settings: { ...(t.settings ?? {}), test_business: true } })
        const issued = await issueApiClient(c, { type: "user", id: ctx.realUser, scopes: "*", platformAdmin: false, memberships: { [ctx.flagged.id]: "owner" } } as any, { name: "owner-on-test", kind: "ai_assistant", preset: "read_only", tenants: [{ tenant: ctx.flagged.id, role: "viewer" }], expires_in_days: 1 })
        const [row] = await tenants.listApiClients({ id: issued.api_client.id })
        expect(row.test_identity).toBe(false)
      })

      it("admin approvals and the applicant queue count production by default", async () => {
        const list = (await api.get("/sedra/app/admin/approvals?status=pending", H(ctx.admin))).data
        expect(list.count).toBe(2)
        expect(list.approvals).toHaveLength(2)
        expect(list.approvals.every((a: any) => a.is_test === false)).toBe(true)
        expect(list.excluded_test_approvals).toBe(3)
        const all = (await api.get("/sedra/app/admin/approvals?status=pending&include_test=1", H(ctx.admin))).data
        expect(all.count).toBe(5)
        expect(all.approvals.filter((a: any) => a.is_test)).toHaveLength(3)
        const page = (await api.get("/sedra/app/admin/approvals?status=pending&include_test=1&limit=2", H(ctx.admin))).data
        expect(page.approvals).toHaveLength(2)
        expect(page.next_cursor).toBeTruthy()

        const applicant = (await issueSession(getContainer(), ctx.realUser, "email")).access_token
        expect((await api.get("/sedra/app/applications", H(applicant))).data.pending_in_queue).toBe(1)
        expect((await api.get("/sedra/app/applications?include_test=1", H(applicant))).data.pending_in_queue).toBe(1) // not an admin
        expect((await api.get("/sedra/app/applications?include_test=1", H(ctx.admin))).data.pending_in_queue).toBe(3)
      })

      it("the predeploy QA metrics audit is a dry run that logs aggregates and hashes only", async () => {
        const c = getContainer()
        const noqat = (await provisionTenant(c, { handle: "noqat", name: "Noqat Trading" })).tenant
        await (c.resolve(TENANT_MODULE) as any).updateTenants({ id: noqat.id, settings: { ...(noqat.settings ?? {}), test_business: true } })
        await (c.resolve(TENANT_MODULE) as any).createTenantMembers({ tenant_id: noqat.id, actor_type: "user", actor_id: ctx.realUser, role: "owner" })
        const gov: any = c.resolve(AGENT_GOVERNANCE_MODULE)
        const access: any = c.resolve(APP_ACCESS_MODULE)
        const [, auditBefore] = await gov.listAndCountAuditLogs({})
        const appsBefore = await access.listVendorApplications({}, { take: 100 })
        const lines: string[] = []
        const logger = { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(`WARN ${m}`), error: (m: string) => lines.push(`ERROR ${m}`) }
        const container = { resolve: (k: string) => (k === "logger" ? logger : c.resolve(k)) }
        await qaMetricsAuditScript({ container } as any)
        expect(lines).toHaveLength(1)
        expect(lines[0].startsWith("[sedra] QA metrics audit (dry run, nothing changed): ")).toBe(true)
        const report = JSON.parse(lines[0].slice(lines[0].indexOf("{")))
        const [nq, ab] = report.businesses
        expect(nq).toMatchObject({ handle: "noqat", exists: true, flags: { test_business: true }, members: { people: 1, people_without_test_flag: 1, owners_without_test_flag: 1 } })
        expect(nq.tenant_hash).toMatch(/^[0-9a-f]{12}$/)
        expect(ab).toEqual({ handle: "arab-backup", exists: false })
        expect(report.qa_seller_applications.would_withdraw).toMatchObject({ count: 2, by_target: { none: 1, test_business: 1 }, by_applicant: { test_identity: 1, not_flagged: 1 } })
        expect(report.qa_seller_applications.would_withdraw.id_hashes.every((h: string) => /^[0-9a-f]{12}$/.test(h))).toBe(true)
        expect(report.qa_handles_without_test_business_flag.count).toBe(1) // qa-lookalike
        // Every section ran (no query errors).
        expect(lines[0]).not.toMatch(/"error"/)
        expect(nq.orders).toMatchObject({ valid_orders: 0 })
        expect(nq.storefront).toHaveProperty("website_published")
        expect(nq.payment_accounts).toMatchObject({ live_enabled: 0 })
        // No ids, emails or names in the log.
        expect(lines[0]).not.toMatch(/@|Noqat Trading|Real Co|vapp_|apic_|tenant_[0-9A-Z]{6}|user_[0-9A-Z]{6}/)
        // Nothing changed.
        const [, auditAfter] = await gov.listAndCountAuditLogs({})
        expect(auditAfter).toBe(auditBefore)
        const appsAfter = await access.listVendorApplications({}, { take: 100 })
        expect(appsAfter.map((a: any) => `${a.id}:${a.status}`).sort()).toEqual(appsBefore.map((a: any) => `${a.id}:${a.status}`).sort())
      })

      it("never rewrites or deletes audit rows", async () => {
        const gov: any = getContainer().resolve(AGENT_GOVERNANCE_MODULE)
        const [, before] = await gov.listAndCountAuditLogs({})
        await overview()
        await overview("?include_test=1")
        const [, after] = await gov.listAndCountAuditLogs({})
        expect(after).toBe(before)
      })
    })
  },
})
