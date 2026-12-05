import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createUsersWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { issueSession } from "../../src/lib/foulad/app-auth"
import { notifyUsers, recipientsFor } from "../../src/lib/foulad/push"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { APP_ACCESS_MODULE } from "../../src/modules/app-access"
import { AGENT_GOVERNANCE_MODULE } from "../../src/modules/agent-governance"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"

jest.setTimeout(240 * 1000)

/**
 * P0 2026-12-05, tenant isolation regression: a business's notifications and approvals reach and show only to people
 * holding a membership in it NOW. Synthetic businesses A, B and a marketplace M; people with one membership, two
 * memberships, a platform administrator who is a member of A only, and a member of B whose membership is revoked.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME || undefined,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("tenant isolation (P0)", () => {
      const ctx: Record<string, any> = {}
      const H = (token: string) => ({ headers: { authorization: `Bearer ${token}` }, validateStatus: () => true })
      const get = async (token: string, path: string) => { const r = await api.get(path, H(token)); expect(r.status).toBe(200); return r.data }
      const post = (token: string, path: string, body: any) => api.post(path, body, H(token))
      const inbox = (token: string, q = "") => get(token, `/sedra/app/notifications${q}`)
      const titles = (d: any) => (d.notifications as any[]).map((n) => n.title).sort()
      const user = async (email: string) => {
        const { result } = await createUsersWorkflow(getContainer()).run({ input: { users: [{ email }] } as any })
        return result[0].id as string
      }

      beforeAll(async () => {
        const c = getContainer()
        const tenants: any = c.resolve(TENANT_MODULE)
        const A = (await provisionTenant(c, { handle: "iso-a", name: "Iso A" })).tenant
        const B = (await provisionTenant(c, { handle: "iso-b", name: "Iso B" })).tenant
        const M = (await provisionTenant(c, { handle: "iso-m", name: "Iso Market" })).tenant
        await tenants.updateTenants({ id: M.id, mode: "marketplace", settings: { accepting_vendors: true } })
        const uA = await user("single@iso-a.bh"), uAB = await user("multi@iso.bh"), admin = await user("admin@iso.bh"), uGone = await user("leaver@iso-b.bh")
        await tenants.createPlatformAdmins({ user_id: admin })
        const members = await tenants.createTenantMembers([
          { tenant_id: A.id, actor_type: "user", actor_id: uA, role: "owner" },
          { tenant_id: A.id, actor_type: "user", actor_id: uAB, role: "owner" },
          { tenant_id: B.id, actor_type: "user", actor_id: uAB, role: "manager" },
          { tenant_id: A.id, actor_type: "user", actor_id: admin, role: "owner" },
          { tenant_id: B.id, actor_type: "user", actor_id: uGone, role: "manager" },
          { tenant_id: M.id, actor_type: "user", actor_id: uAB, role: "manager" },
        ])
        const tok = async (id: string) => (await issueSession(c, id, "email")).access_token as string
        Object.assign(ctx, { A, B, M, uA, uAB, admin, uGone, goneMembership: members.find((m: any) => m.actor_id === uGone).id })
        Object.assign(ctx, { tA: await tok(uA), tAB: await tok(uAB), tAdmin: await tok(admin), tGone: await tok(uGone) })

        // A business event of B goes to B's members only: never to the platform administrator for being one.
        expect((await recipientsFor(c, B.id)).sort()).toEqual([uAB, uGone].sort())
        await notifyUsers(c, await recipientsFor(c, B.id), { title: "B approval", body: "x", data: { type: "approval", tenant_id: B.id } })
        await notifyUsers(c, await recipientsFor(c, A.id), { title: "A order", body: "x", data: { type: "order", tenant_id: A.id } })
        // A sender that names the wrong people: the central delivery guard drops everyone who is not a member of B.
        await notifyUsers(c, [uA, admin, uAB], { title: "B website offline", body: "x", data: { type: "website", tenant_id: B.id } })
        // Platform notifications about B reach platform administrators only.
        await notifyUsers(c, [admin, uA, uAB], { title: "Review B", body: "x", data: { type: "verification_review", tenant_id: B.id } })
        await notifyUsers(c, [uA], { title: "Your phone changed", body: "x", data: { type: "account_security" } })
        // A row delivered before the fix (the old fan-out to platform administrators) must stay invisible.
        await (c.resolve(APP_ACCESS_MODULE) as any).createAppNotifications({ user_id: admin, tenant_id: B.id, type: "approval", title: "Leaked B row", body: "x", data: { type: "approval" } })
      })

      it("delivers a business's notifications to its current members only", async () => {
        const rows = await (getContainer().resolve(APP_ACCESS_MODULE) as any).listAppNotifications({ tenant_id: ctx.B.id }, { take: 100 })
        const byTitle = (t: string) => rows.filter((r: any) => r.title === t).map((r: any) => r.user_id).sort()
        expect(byTitle("B approval")).toEqual([ctx.uAB, ctx.uGone].sort())
        expect(byTitle("B website offline")).toEqual([ctx.uAB])
        expect(byTitle("Review B")).toEqual([ctx.admin])
      })

      it("a platform administrator's inbox, counts and summary show only their own businesses and platform items", async () => {
        const all = await inbox(ctx.tAdmin)
        expect(titles(all)).toEqual(["A order", "Review B"])
        expect(all.unread_count).toBe(2)
        expect(await inbox(ctx.tAdmin, `?tenant_id=${ctx.B.id}`)).toMatchObject({ notifications: [], unread_count: 0 })
        expect(titles(await inbox(ctx.tAdmin, `?tenant_id=${ctx.A.id}`))).toEqual(["A order"])
        const sum = await get(ctx.tAdmin, "/sedra/app/notifications/summary?group_by=tenant")
        expect(sum.groups.map((g: any) => g.tenant_id).sort()).toEqual([ctx.A.id, ctx.B.id].sort()) // A order + platform review of B
        expect((await get(ctx.tAdmin, `/sedra/app/notifications/summary?tenant_id=${ctx.B.id}`)).totals.unread).toBe(1) // the platform review only
        // In Merchant View the platform role adds nothing: the review of B disappears too.
        const mv = (await api.get("/sedra/app/notifications", { headers: { authorization: `Bearer ${ctx.tAdmin}`, "x-sedra-context": "merchant" } })).data
        expect(titles(mv)).toEqual(["A order"])
        // The leaked row can be neither read, marked nor archived.
        const leaked = (await (getContainer().resolve(APP_ACCESS_MODULE) as any).listAppNotifications({ user_id: ctx.admin, title: "Leaked B row" }, { take: 1 }))[0]
        expect((await post(ctx.tAdmin, "/sedra/app/notifications/read", { ids: [leaked.id] })).data.marked_read).toBe(0)
        expect((await post(ctx.tAdmin, "/sedra/app/notifications/archive", { ids: [leaked.id] })).data.archived).toBe(0)
      })

      it("a person with one membership sees only that business; with two, each business separately", async () => {
        expect(titles(await inbox(ctx.tA))).toEqual(["A order", "Your phone changed"])
        expect(await inbox(ctx.tA, `?tenant_id=${ctx.B.id}`)).toMatchObject({ notifications: [], unread_count: 0 })
        expect(titles(await inbox(ctx.tAB))).toEqual(["A order", "B approval", "B website offline"])
        expect(await inbox(ctx.tAB, `?tenant_id=${ctx.A.id}`)).toMatchObject({ unread_count: 1 })
        expect(await inbox(ctx.tAB, `?tenant_id=${ctx.B.id}`)).toMatchObject({ unread_count: 2 })
      })

      it("revoking a membership hides that business at once and stops further delivery", async () => {
        expect(titles(await inbox(ctx.tGone, `?tenant_id=${ctx.B.id}`))).toEqual(["B approval"])
        await (getContainer().resolve(TENANT_MODULE) as any).deleteTenantMembers([ctx.goneMembership])
        expect(await inbox(ctx.tGone)).toMatchObject({ notifications: [], unread_count: 0, unread_count_all: 0 })
        expect(await inbox(ctx.tGone, `?tenant_id=${ctx.B.id}`)).toMatchObject({ notifications: [] })
        await notifyUsers(getContainer(), [ctx.uGone, ctx.uAB], { title: "B after revoke", body: "x", data: { type: "booking", tenant_id: ctx.B.id } })
        const rows = await (getContainer().resolve(APP_ACCESS_MODULE) as any).listAppNotifications({ title: "B after revoke" }, { take: 10 })
        expect(rows.map((r: any) => r.user_id)).toEqual([ctx.uAB])
      })

      it("the approvals feed and badge show member businesses only; the platform list stays in the admin API", async () => {
        const apr = await (getContainer().resolve(AGENT_GOVERNANCE_MODULE) as any).createApprovalRequests({ tenant_id: ctx.B.id, capability: "orders.refund", input: {}, requested_by_type: "api_client", requested_by_id: "cl_iso", expires_at: new Date(Date.now() + 3600e3) })
        const ids = (d: any) => (d.approvals as any[]).map((a) => a.id)
        expect(ids(await get(ctx.tAdmin, "/sedra/app/approvals"))).not.toContain(apr.id)
        expect(ids(await get(ctx.tAdmin, `/sedra/app/approvals?tenant=${ctx.B.id}`))).toEqual([])
        expect((await get(ctx.tAdmin, "/sedra/app/me")).pending_approvals).toBe(0)
        expect(ids(await get(ctx.tA, "/sedra/app/approvals"))).not.toContain(apr.id)
        expect(ids(await get(ctx.tAB, "/sedra/app/approvals"))).toContain(apr.id)
        expect(ids(await get(ctx.tAdmin, "/sedra/app/admin/approvals?status=pending"))).toContain(apr.id)
      })

      it("an object id under another business's URL is refused (no cross-business action or audit)", async () => {
        const p = await (getContainer().resolve(MARKETPLACE_MODULE) as any).createMarketplaceParticipations({ marketplace_tenant_id: ctx.M.id, merchant_tenant_id: ctx.A.id, status: "pending", requested_by: "user:x" })
        // uAB manages both B and the marketplace M: through B's URL the participation of M is not found.
        const st = async (path: string, body: any) => { const r = await post(ctx.tAB, `/sedra/app/businesses/${ctx.B.id}/marketplace/${path}`, body); return `${r.status}:${r.data?.code ?? r.data?.type ?? ""}` }
        const got = {
          suspend: await st(`operator/participants/${p.id}/suspend`, {}),
          decide: await st(`operator/participants/${p.id}/decide`, { approve: false }),
          withdraw: await st(`participations/${p.id}/withdraw`, {}),
        }
        for (const v of Object.values(got)) expect(["403", "404"]).toContain(v.split(":")[0])
        expect((await (getContainer().resolve(MARKETPLACE_MODULE) as any).retrieveMarketplaceParticipation(p.id)).status).toBe("pending")
      })
    })
  },
})
