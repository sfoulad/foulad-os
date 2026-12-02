import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createUsersWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { invoke } from "../../src/lib/foulad/pipeline"
import "../../src/lib/foulad/capabilities"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { runBusinessWorkspace } from "../../src/jobs/business-workspace"
import { runLivingOffice } from "../../src/jobs/living-office"
import { offeredScopes } from "../../src/lib/foulad/authz"

jest.setTimeout(240 * 1000)

/**
 * Readiness of Business Workspace (SEDRA_BUSINESS_WORKSPACE) and Living Office (SEDRA_LIVING_OFFICE) on real Postgres
 * with the release flags ON, as production would run them (lane W readiness report): the workspace capabilities and
 * job work end to end through the pipeline; AI connections only propose; the Living Office stays closed for every
 * business that has not passed its activation gates (and for real businesses entirely), and its job does nothing
 * without an activation. Nothing here calls a model.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME || undefined,
  env: {},
  testSuite: ({ getContainer }) => {
    describe("Business Workspace and Living Office readiness (flags on)", () => {
      const ctx: Record<string, any> = {}
      const ON = { ...process.env, SEDRA_BUSINESS_WORKSPACE: "true", SEDRA_LIVING_OFFICE: "true" }
      const owner = () => ({ type: "user" as const, id: ctx.ownerId, scopes: "*" as const, platformAdmin: false, memberships: { [ctx.shop.id]: "owner" as const } })
      const assistant = () => ({ type: "api_client" as const, id: "apic_readiness", name: "Assistant", scopes: ["memory:read", "memory:write"] as any, platformAdmin: false, memberships: { [ctx.shop.id]: "operator" as const } })
      let n = 0
      const call = (actor: any, capability: string, input: any, channel: any = "app") =>
        invoke(getContainer(), actor, { capability, tenant: ctx.shop.id, input, idempotency_key: `it-ready-${++n}-${Date.now()}` }, { channel }) as Promise<any>
      const saved: Record<string, string | undefined> = {}

      beforeAll(() => { for (const k of ["SEDRA_BUSINESS_WORKSPACE", "SEDRA_LIVING_OFFICE"]) { saved[k] = process.env[k]; process.env[k] = "true" } })
      afterAll(() => { for (const k of Object.keys(saved)) process.env[k] = saved[k] })

      beforeEach(async () => {
        const c = getContainer()
        ctx.shop = (await provisionTenant(c, { handle: `ready${Date.now()}`, name: "Ready Shop" })).tenant // a real (non-test) business
        const { result } = await createUsersWorkflow(c).run({ input: { users: [{ email: `owner${Date.now()}@ready.bh` }] } as any })
        ctx.ownerId = result[0].id
        await (c.resolve(TENANT_MODULE) as any).createTenantMembers([{ tenant_id: ctx.shop.id, actor_type: "user", actor_id: ctx.ownerId, role: "owner" }])
      })

      it("Business Workspace: memory, tasks, recommendations, reviews and the brief work end to end; assistants only propose", async () => {
        expect(offeredScopes(["memory:read", "memory:write", "orders:read"], ON)).toEqual(["memory:read", "memory:write", "orders:read"])
        const mem = await call(owner(), "memory.entries.write", { kind: "fact", title: "Delivery fee", body: "Delivery is 1 BHD inside Manama." })
        expect(mem).toMatchObject({ ok: true, status: "success" })
        const task = await call(owner(), "memory.assignments.save", { title: "Photograph new stock", executor: "person", assignee: { type: "role", id: "manager" } })
        expect(task.ok).toBe(true)
        const rec = await call(assistant(), "memory.recommendations.propose", { title: "Bundle mugs", body: "Mugs sell together.", evidence: [{ source: "reports_product_performance", summary: "Mugs top seller" }] }, "mcp")
        expect(rec).toMatchObject({ ok: true, status: "success" })
        // Deciding is people-only: the assistant's call becomes an approval request, nothing is decided.
        const decide = await call(assistant(), "memory.recommendations.respond", { id: rec.data.recommendation.id, outcome: "accept" }, "mcp")
        expect(decide).toMatchObject({ ok: false, error: { code: "tenant_forbidden" } }) // an operator-seat assistant cannot even propose a decision
        const mgrAssistant = { ...assistant(), memberships: { [ctx.shop.id]: "manager" as const } }
        const proposal = await call(mgrAssistant, "memory.recommendations.respond", { id: rec.data.recommendation.id, outcome: "accept" }, "mcp")
        expect(proposal.status).toBe("pending_approval") // a manager-seat assistant only creates an approval request
        const review = await call(owner(), "memory.reviews.prepare", {})
        expect(review.ok).toBe(true)
        const brief = await call(owner(), "memory.context", {})
        expect(brief.ok).toBe(true)
        expect(JSON.stringify(brief.data)).toContain("Photograph new stock")
        const feed = await call(owner(), "memory.activity.list", {})
        expect(feed.ok).toBe(true)
        expect(feed.data.count ?? feed.data.activity?.length ?? feed.data.items?.length).toBeGreaterThanOrEqual(3)
        // The housekeeping job runs with the flag on (weekly pack on Mondays for businesses that use the workspace).
        const monday = new Date("2026-11-30T04:30:00Z")
        const job: any = await runBusinessWorkspace(getContainer(), monday, ON)
        expect(job).toMatchObject({ businesses: expect.any(Number) })
        expect(job.skipped).toBeUndefined()
        expect(job.reviews_prepared).toBeGreaterThanOrEqual(1)
        expect(await runBusinessWorkspace(getContainer(), monday, ON)).toMatchObject({ reviews_prepared: 0 }) // idempotent per period
      })

      it("Living Office: flag on but no activation means closed for every business, and the job does nothing", async () => {
        const feed = await call(owner(), "office.feed", {})
        expect(feed).toMatchObject({ ok: false, error: { code: "forbidden", details: { reason: "living_office_not_enabled" } } })
        const create = await call(owner(), "office.assignments.create", { specialist: "inventory", instruction: "Count the stock" })
        expect(create.error.details.reason).toBe("living_office_not_enabled")
        const r: any = await runLivingOffice(getContainer(), ON)
        expect(r).toMatchObject({ runs_abandoned: 0 })
        expect(r.businesses ?? 0).toBe(0)
        // Specialist personalisation (Build 13) is independent of both flags and keeps working.
        expect((await call(owner(), "office.personalisation.get", {})).ok).toBe(true)
        const { rows } = await getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`select count(*)::int as n from foulad_business_activity where tenant_id = ? and entity_type = 'commerce'`, [ctx.shop.id])
        expect(rows[0].n).toBe(0)
      })
    })
  },
})
