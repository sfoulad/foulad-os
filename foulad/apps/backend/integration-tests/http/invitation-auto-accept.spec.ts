import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createUsersWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { forgetNoPendingInvitations, issueSession } from "../../src/lib/foulad/app-auth"
import { generateInviteCode } from "../../src/lib/foulad/invites"
import { kvDel } from "../../src/lib/foulad/onboarding/kv"
import { QA_SESSION_PROVIDER } from "../../src/lib/foulad/qa-auth"
import { PROVEN_EMAIL_KEY } from "../../src/lib/foulad/identity-policy"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { APP_ACCESS_MODULE } from "../../src/modules/app-access"
import { AGENT_GOVERNANCE_MODULE } from "../../src/modules/agent-governance"

jest.setTimeout(240 * 1000)

/**
 * A person who is already signed in picks up a team invitation addressed to their PROVEN email on their next /me or
 * session refresh, without signing out. Same policy as sign-in: unproven and placeholder emails never accept, expired
 * invitations are not accepted, an existing member is left alone, other emails are ignored, QA sessions never accept
 * on this path, concurrent calls accept once, and each acceptance is audited once.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("Email-bound invitations on refresh and /me", () => {
      const H = (token: string) => ({ headers: { authorization: `Bearer ${token}` }, validateStatus: () => true })
      let shop: any
      let n = 0
      const svc = (k: string): any => getContainer().resolve(k)

      async function user(email: string, proven: boolean) {
        const { result } = await createUsersWorkflow(getContainer()).run({ input: { users: [{ email, ...(proven ? { metadata: { [PROVEN_EMAIL_KEY]: email.toLowerCase() } } : {}) }] } as any })
        return result[0].id as string
      }
      /** A person who signed in with Apple (so an unproven address is judged "created by a sign-in"). */
      async function signedIn(email: string, proven: boolean, provider = "apple") {
        const id = await user(email, proven)
        await svc(APP_ACCESS_MODULE).createAppIdentities({ provider: "apple", subject: `sub-${++n}`, email, email_verified: false, is_private_relay: false, user_id: id })
        const s = await issueSession(getContainer(), id, provider, "test")
        return { id, ...s }
      }
      /** Like team.invitations.create: the row, then the invitee's cached "none" is cleared. */
      async function invite(email: string, o: { tenant?: string; role?: string; expiresInMs?: number } = {}) {
        const { hash } = generateInviteCode()
        const inv = await svc(APP_ACCESS_MODULE).createInvitations({
          code_hash: hash, email, tenant_id: o.tenant ?? shop.id, vendor_id: null, role: o.role ?? "manager",
          expires_at: new Date(Date.now() + (o.expiresInMs ?? 7 * 864e5)), invited_by: "user_inviter",
        })
        await forgetNoPendingInvitations(getContainer(), email)
        return inv
      }
      const invitation = async (id: string) => (await svc(APP_ACCESS_MODULE).listInvitations({ id }, { take: 1 }))[0]
      const memberships = (userId: string) => svc(TENANT_MODULE).listTenantMembers({ actor_type: "user", actor_id: userId }, { take: 50 })
      const acceptAudits = (userId: string) => svc(AGENT_GOVERNANCE_MODULE).listAuditLogs({ actor_id: userId, capability: "team.invitations.accept" }, { take: 50 })

      beforeEach(async () => {
        shop = (await provisionTenant(getContainer(), { handle: `shop${++n}`, name: "Gulf Shop" })).tenant
      })

      it("a proven email: accepted on /me, and the business is in the same response (audited once)", async () => {
        const me = await signedIn("Nora@Shop.bh", true)
        // Before the invitation exists: nothing to accept (and the "none" result is cached).
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        const inv = await invite("nora@shop.bh")
        const r = await api.get("/sedra/app/me", H(me.access_token))
        expect(r.status).toBe(200)
        expect(r.data.businesses.map((b: any) => [b.tenant_id, b.role])).toEqual([[shop.id, "manager"]])
        expect(r.data.routing.pending_invitations).toEqual([])
        expect(await invitation(inv.id)).toMatchObject({ status: "accepted", accepted_by: me.id })
        const audits = await acceptAudits(me.id)
        expect(audits).toHaveLength(1)
        expect(audits[0]).toMatchObject({ tenant_id: shop.id, status: "success" })
        expect(audits[0].input_redacted).toMatchObject({ invitation_id: inv.id, via: "me" })
        // Idempotent: another /me changes nothing.
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toHaveLength(1)
        expect(await memberships(me.id)).toHaveLength(1)
        expect(await acceptAudits(me.id)).toHaveLength(1)
      })

      it("a proven email: accepted on session refresh", async () => {
        const me = await signedIn("omar@shop.bh", true)
        const inv = await invite("OMAR@shop.bh".toLowerCase())
        const r = await api.post("/sedra/app/auth/refresh", { refresh_token: me.refresh_token }, { validateStatus: () => true })
        expect(r.status).toBe(200)
        expect(r.data.access_token).toBeTruthy()
        expect(await invitation(inv.id)).toMatchObject({ status: "accepted", accepted_by: me.id })
        expect((await memberships(me.id)).map((m: any) => m.tenant_id)).toEqual([shop.id])
        const [a] = await acceptAudits(me.id)
        expect(a.input_redacted).toMatchObject({ invitation_id: inv.id, via: "session_refresh" })
        const after = await api.get("/sedra/app/me", H(r.data.access_token))
        expect(after.data.businesses.map((b: any) => b.tenant_id)).toEqual([shop.id])
      })

      it("an unproven email is never accepted (neither on /me nor on refresh)", async () => {
        const me = await signedIn("victim@company.com", false)
        const inv = await invite("victim@company.com")
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        await kvDel(getContainer(), `sedra:invites:none:${me.id}`) // so refresh really re-checks
        expect((await api.post("/sedra/app/auth/refresh", { refresh_token: me.refresh_token }, { validateStatus: () => true })).status).toBe(200)
        expect((await invitation(inv.id)).status).toBe("pending")
        expect(await memberships(me.id)).toEqual([])
      })

      it("a placeholder (@users.sedra.invalid) email is never accepted", async () => {
        const email = `apple.${Date.now()}@users.sedra.invalid`
        const me = await signedIn(email, true)
        const inv = await invite(email)
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        expect((await invitation(inv.id)).status).toBe("pending")
      })

      it("an expired invitation is not accepted", async () => {
        const me = await signedIn("late@shop.bh", true)
        const inv = await invite("late@shop.bh", { expiresInMs: -60_000 })
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        expect((await invitation(inv.id)).status).not.toBe("accepted")
        expect(await memberships(me.id)).toEqual([])
      })

      it("an existing member is a no-op (role unchanged, invitation untouched)", async () => {
        const me = await signedIn("owner@shop.bh", true)
        await svc(TENANT_MODULE).createTenantMembers({ tenant_id: shop.id, actor_type: "user", actor_id: me.id, role: "owner" })
        const inv = await invite("owner@shop.bh", { role: "viewer" })
        const r = await api.get("/sedra/app/me", H(me.access_token))
        expect(r.data.businesses.map((b: any) => [b.tenant_id, b.role])).toEqual([[shop.id, "owner"]])
        expect((await invitation(inv.id)).status).toBe("pending")
        expect(await acceptAudits(me.id)).toEqual([])
      })

      it("an invitation for a different email is ignored", async () => {
        const me = await signedIn("sara@shop.bh", true)
        const inv = await invite("sara.other@shop.bh")
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        expect((await invitation(inv.id)).status).toBe("pending")
      })

      it("a QA session never accepts on this path (QA scope)", async () => {
        const me = await signedIn("qa-sedra-it@example.com", true, QA_SESSION_PROVIDER)
        const inv = await invite("qa-sedra-it@example.com")
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        expect((await api.post("/sedra/app/auth/refresh", { refresh_token: me.refresh_token }, { validateStatus: () => true })).status).toBe(200)
        expect((await invitation(inv.id)).status).toBe("pending")
        expect(await memberships(me.id)).toEqual([])
      })

      it("concurrent /me calls accept once", async () => {
        const me = await signedIn("race@shop.bh", true)
        const other = (await provisionTenant(getContainer(), { handle: `other${++n}`, name: "Other" })).tenant
        await invite("race@shop.bh")
        await invite("race@shop.bh", { tenant: other.id, role: "viewer" })
        const rs = await Promise.all(Array.from({ length: 6 }, () => api.get("/sedra/app/me", H(me.access_token))))
        expect(rs.every((r) => r.status === 200)).toBe(true)
        // Every response that ran after the acceptance shows both businesses; at least one does.
        expect(rs.some((r) => r.data.businesses.length === 2)).toBe(true)
        const ms = await memberships(me.id)
        expect(ms.map((m: any) => m.tenant_id).sort()).toEqual([shop.id, other.id].sort())
        expect(await acceptAudits(me.id)).toHaveLength(2)
      })

      it("a cached 'none' holds without a new invitation, and a new invitation clears it", async () => {
        const me = await signedIn("fresh@shop.bh", true)
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        // A row written without clearing the cache waits for the "none" marker (60 s) ...
        const { hash } = generateInviteCode()
        const quiet = await svc(APP_ACCESS_MODULE).createInvitations({ code_hash: hash, email: "fresh@shop.bh", tenant_id: shop.id, vendor_id: null, role: "viewer", expires_at: new Date(Date.now() + 864e5), invited_by: "user_inviter" })
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toEqual([])
        expect((await invitation(quiet.id)).status).toBe("pending")
        // ... and the invitation path clears it (email compared case-insensitively).
        await forgetNoPendingInvitations(getContainer(), "FRESH@shop.bh")
        expect((await api.get("/sedra/app/me", H(me.access_token))).data.businesses).toHaveLength(1)
      })
    })
  },
})
