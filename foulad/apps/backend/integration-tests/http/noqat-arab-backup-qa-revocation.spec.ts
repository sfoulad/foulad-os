import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createUsersWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { generateSecret } from "../../src/lib/foulad/keys"
import { ALL_SCOPES } from "../../src/lib/foulad/authz"
import { hashId } from "../../src/lib/foulad/qa-metrics-audit"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { APP_ACCESS_MODULE } from "../../src/modules/app-access"
import revocation, { noqatArabBackupQaRevocation } from "../../src/migration-scripts/noqat-arab-backup-qa-revocation"

jest.setTimeout(240 * 1000)

/** Owner decision 2026-11-30: revoke confirmed QA credentials and memberships on noqat / arab-backup (real Postgres). */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME,
  env: {},
  testSuite: ({ getContainer }) => {
    describe("noqat / arab-backup QA revocation", () => {
      const svc = () => getContainer().resolve(TENANT_MODULE) as any
      const access = () => getContainer().resolve(APP_ACCESS_MODULE) as any
      const pg = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
      async function user(email: string, metadata?: any) {
        const { result } = await createUsersWorkflow(getContainer()).run({ input: { users: [{ email, ...(metadata ? { metadata } : {}) }] } as any })
        return result[0].id as string
      }
      async function cred(createdBy: string, tenantIds: string[], o: any = {}) {
        const s = generateSecret("fos_ai")
        const c = await svc().createApiClients({ name: "agent", key_prefix: s.prefix, key_hash: s.hash, scopes: { scopes: ALL_SCOPES }, created_by: createdBy, ...o })
        for (const t of tenantIds) await svc().createTenantMembers({ tenant_id: t, actor_type: "api_client", actor_id: c.id, role: "viewer" })
        return c.id as string
      }
      const capture = () => {
        const lines: string[] = []
        const logger = { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(`WARN ${m}`), error: (m: string) => lines.push(`ERROR ${m}`) }
        const c = getContainer()
        return { lines, container: { resolve: (k: string) => (k === "logger" ? logger : c.resolve(k)) } as any }
      }

      it("revokes confirmed QA items only, keeps everything else, is idempotent and logs aggregates", async () => {
        const c = getContainer()
        const noqat = (await provisionTenant(c, { handle: "noqat", name: "Noqat Trading" })).tenant
        const ab = (await provisionTenant(c, { handle: "arab-backup", name: "Arab Backup" })).tenant
        const store = (await provisionTenant(c, { handle: "foulad-store", name: "Store" })).tenant
        const qaShop = (await provisionTenant(c, { handle: "qa-shop", name: "QA Shop" })).tenant
        await svc().updateTenants({ id: qaShop.id, settings: { test_business: true } })

        const qaOwner = await user("qa-sedra-owner-1@example.com", { sedra_qa_identity: true })
        const qaTeam = await user("qa-sedra-team-1@example.com")
        const realStaff = await user("layla.staff@gmail.com")
        const flagged = await user("sara.real@gmail.com", { sedra_qa_identity: true })
        const demo = await user("owner@midad-store.demo")
        const qaAb = await user("qa-sedra-owner-2@example.com")
        const storeOwner = await user("owner.real@gmail.com")
        await svc().createTenantMembers([
          { tenant_id: noqat.id, actor_type: "user", actor_id: qaOwner, role: "owner" },
          { tenant_id: noqat.id, actor_type: "user", actor_id: qaTeam, role: "manager" },
          { tenant_id: noqat.id, actor_type: "user", actor_id: realStaff, role: "operator" },
          { tenant_id: noqat.id, actor_type: "user", actor_id: flagged, role: "viewer" },
          { tenant_id: ab.id, actor_type: "user", actor_id: demo, role: "owner" },
          { tenant_id: ab.id, actor_type: "user", actor_id: qaAb, role: "owner" },
          { tenant_id: store.id, actor_type: "user", actor_id: storeOwner, role: "owner" },
        ])
        const qaCred = await cred(qaOwner, [noqat.id], { scopes: { scopes: ALL_SCOPES, pending: { requested: ["x"] } } })
        const realCred = await cred(realStaff, [noqat.id])
        const multiCred = await cred(qaTeam, [noqat.id, qaShop.id], { test_identity: true })
        const abCred = await cred(qaAb, [ab.id], { test_identity: true })
        const exp = new Date(Date.now() + 864e5)
        const invs = await access().createInvitations([
          { code_hash: "n1", email: "qa-sedra-team-2@example.com", tenant_id: noqat.id, role: "viewer", status: "pending", expires_at: exp, invited_by: qaOwner },
          { code_hash: "n2", email: null, tenant_id: noqat.id, role: "viewer", status: "pending", expires_at: exp, invited_by: qaOwner },
          { code_hash: "n3", email: "new.staff@gmail.com", tenant_id: noqat.id, role: "viewer", status: "pending", expires_at: exp, invited_by: realStaff },
          { code_hash: "a1", email: "qa-sedra-team-3@example.com", tenant_id: ab.id, role: "viewer", status: "pending", expires_at: exp, invited_by: demo },
          { code_hash: "q1", email: "qa-sedra-team-4@example.com", tenant_id: qaShop.id, role: "viewer", status: "pending", expires_at: exp, invited_by: qaTeam },
        ])
        const customers: any = c.resolve(Modules.CUSTOMER)
        const [shopper, qaShopper] = await customers.createCustomers([
          { email: "layla.real@gmail.com", has_account: true },
          { email: "qa-shopper@sedra-qa.test", has_account: true, metadata: { sedra_qa_identity: true } },
        ])
        await (c.resolve(ContainerRegistrationKeys.LINK) as any).create([shopper, qaShopper].map((cu: any) => ({ foulad_tenant: { foulad_tenant_id: noqat.id }, [Modules.CUSTOMER]: { customer_id: cu.id } })))

        const counts = async () => Promise.all(["foulad_tenant_member", "foulad_api_client", "foulad_invitation", "customer", "\"user\"", "foulad_tenant"].map(async (t) => (await pg().raw(`select count(*)::int as n from ${t}`)).rows[0].n))
        const tenantsBefore = (await pg().raw(`select id, status, settings, domains, updated_at from foulad_tenant order by id`)).rows
        const rowsBefore = await counts()

        // Phase 1, the run-once script itself: PLAN ONLY. Logs the plan under the PLAN marker and writes nothing.
        const auditCount = async () => (await pg().raw(`select count(*)::int as n from foulad_audit_log where actor_id = 'migration:noqat-arab-backup-qa-revocation'`)).rows[0].n
        const statuses = async () => (await pg().raw(`select id, deleted_at::text as v from foulad_tenant_member union all select id, status::text || coalesce(scopes::text, '') from foulad_api_client union all select id, status::text from foulad_invitation order by 1`)).rows
        const statusBefore = await statuses()
        const plan = capture()
        await revocation({ container: plan.container })
        expect(await statuses()).toEqual(statusBefore)
        expect(await auditCount()).toBe(0)
        expect(plan.lines.every((l) => l.startsWith("[sedra] PLAN noqat/arab-backup"))).toBe(true)
        const planned = plan.lines.filter((l) => / (noqat|arab-backup) \(plan only, nothing changed\): /.test(l)).map((l) => JSON.parse(l.slice(l.indexOf("{"))))
        expect(planned.map((b) => [b.handle, b.planned, b.refused ?? null])).toEqual([
          ["noqat", { owner_seats: 1, team_seats: 1, invitations: 1, credentials: 1, credential_seats: 1 }, null],
          ["arab-backup", { owner_seats: 1, team_seats: 0, invitations: 0, credentials: 1, credential_seats: 0 }, null],
        ])
        const live = async (tenantId: string) => (await pg().raw(`select actor_id from foulad_tenant_member where tenant_id = ? and deleted_at is null order by actor_id`, [tenantId])).rows.map((r: any) => r.actor_id)
        expect((await live(noqat.id)).length).toBe(7)

        // Phase 2 (the follow-up apply script): apply: true.
        const r = await noqatArabBackupQaRevocation(c, { apply: true })
        expect(r.businesses[0]).toMatchObject({ ownerless: true, applied: { owner_seats_removed: 1, team_seats_removed: 1, credentials_revoked: 1, credential_seats_removed: 1, invitations_revoked: 1, audit_rows: 5 } })
        expect(r.businesses[1]).toMatchObject({ ownerless: false, applied: { owner_seats_removed: 1, credentials_revoked: 1, audit_rows: 2 }, ambiguous: { owners: [{ hash: hashId(demo), reasons: ["legacy_seed_email"] }] } })

        expect((await live(noqat.id)).sort()).toEqual([realStaff, flagged, qaCred, realCred].sort())
        expect(await live(ab.id)).toEqual([abCred, demo].sort())
        expect((await live(qaShop.id))).toEqual([multiCred])
        expect(await live(store.id)).toEqual([storeOwner])
        const status = async (id: string) => (await pg().raw(`select status, scopes from foulad_api_client where id = ?`, [id])).rows[0]
        expect((await status(qaCred)).status).toBe("revoked")
        expect((await status(qaCred)).scopes.pending).toBeNull()
        expect((await status(abCred)).status).toBe("revoked")
        expect((await status(realCred)).status).toBe("active")
        expect((await status(multiCred)).status).toBe("active")
        const inv = (await pg().raw(`select id, status from foulad_invitation`)).rows
        expect(Object.fromEntries(inv.map((i: any) => [i.id, i.status]))).toEqual(Object.fromEntries(invs.map((i: any, k: number) => [i.id, k === 0 ? "revoked" : "pending"])))
        // Nothing deleted: the same number of rows everywhere; tenant status, settings and domains unchanged.
        expect(await counts()).toEqual(rowsBefore)
        expect((await pg().raw(`select id, status, settings, domains, updated_at from foulad_tenant order by id`)).rows).toEqual(tenantsBefore)
        const audits = (await pg().raw(`select tenant_id, capability, channel from foulad_audit_log where actor_id = 'migration:noqat-arab-backup-qa-revocation'`)).rows
        expect(audits).toHaveLength(7)
        expect(audits.every((a: any) => [noqat.id, ab.id].includes(a.tenant_id) && a.channel === "migration.qa")).toBe(true)
        expect(r.readiness[0]).toMatchObject({ handle: "noqat", people: { owners: { total: 0 } }, customers: { total: 2, genuine: 1, qa: 1 }, orders: { open: 0 } })
        expect(JSON.stringify(r.readiness)).not.toMatch(/"error"/)

        // Idempotent: applying again changes nothing; the logs carry aggregates only.
        const again = await noqatArabBackupQaRevocation(c, { apply: true })
        for (const b of again.businesses) expect(b.applied!.audit_rows).toBe(0)
        expect(await auditCount()).toBe(audits.length)
        const { lines, container } = capture()
        await revocation({ container })
        expect(await auditCount()).toBe(audits.length)
        const all = [...plan.lines, ...lines].join("\n")
        for (const raw of ["@example.com", "@gmail.com", ".demo", noqat.id, qaOwner, qaCred, invs[0].id]) expect(all).not.toContain(raw)
        expect(lines.some((l) => l.includes("archival readiness noqat"))).toBe(true)
      })
    })
  },
})
