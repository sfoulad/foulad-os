import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../src/modules/tenant"
import { customerHasVerifiedPhone } from "../../src/lib/foulad/customer-auth"
import { pgCounterStore, setCounterStoreForTests, inSeconds } from "../../src/lib/foulad/shopper-phone/counters"
import { setIdentityToolkitTransportForTests } from "../../src/lib/foulad/shopper-phone/identity-toolkit"
import { setAppCheckVerifierForTests } from "../../src/lib/foulad/shopper-phone/app-check"
import { startPhoneSignIn } from "../../src/lib/foulad/shopper-phone/flow"
import { phoneSignIn, findPhoneMethod, PHONE_PROVIDER } from "../../src/lib/foulad/shopper-phone/identity"
import { updatePhoneSmsSettings } from "../../src/lib/foulad/shopper-phone/settings"

jest.setTimeout(180 * 1000)

/**
 * Shopper phone sign-in on real Postgres (ADR 0018). Firebase is never called: Identity Toolkit and App Check are
 * mocked. Proves: atomic SMS limits under concurrency, the linking rules (no silent merge, no duplicates, recycled
 * numbers, order history kept) and that the admin controls answer 401/403 to anyone but a platform administrator.
 */
const LIVE = { NODE_ENV: "production", FIREBASE_PROJECT_ID: "proj", FIREBASE_PROJECT_NUMBER: "123456789", CUSTOMER_PHONE_SIGNIN: "1", FIREBASE_AUTH_SERVER_API_KEY: "server-key", SEDRA_PHONE_PRODUCTION: "1" }
const APP_CHECK = `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")}.e30.sig`
const proof = (e164: string, extra: any = {}) => ({ e164, country: "BH", firebase_uid: `fb-${e164}`, test_number: false, production: true, ...extra })

medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME || undefined,
  env: {},
  testSuite: ({ api, getContainer }) => {
    let sends = 0
    beforeAll(() => {
      setCounterStoreForTests(pgCounterStore)
      setAppCheckVerifierForTests(async () => ({ sub: "1:123456789:web:abc" }))
      setIdentityToolkitTransportForTests(async () => { sends++; return { status: 200, json: async () => ({ sessionInfo: `s-${sends}` }) } })
    })
    afterAll(() => { setAppCheckVerifierForTests(null); setIdentityToolkitTransportForTests(null) })

    describe("atomic SMS limits on Postgres", () => {
      it("40 parallel reservations of a limit of 1: exactly one passes", async () => {
        const c = getContainer()
        const r = await Promise.all(Array.from({ length: 40 }, () => pgCounterStore.reserve(c, [{ key: "it:one", limit: 1, windowEnd: inSeconds(60) }])))
        expect(r.filter((x) => x.ok)).toHaveLength(1)
        expect(await pgCounterStore.read(c, ["it:one"])).toEqual({ "it:one": 1 })
      })
      it("a refused multi-key reservation counts nothing (rolled back)", async () => {
        const c = getContainer()
        await pgCounterStore.reserve(c, [{ key: "it:full", limit: 1, windowEnd: inSeconds(60) }])
        const r = await pgCounterStore.reserve(c, [{ key: "it:a", limit: 5, windowEnd: inSeconds(60) }, { key: "it:full", limit: 1, windowEnd: inSeconds(60) }])
        expect(r).toEqual({ ok: false, key: "it:full" })
        expect(await pgCounterStore.read(c, ["it:a"])).toEqual({})
      })
      it("30 parallel sends with a daily limit of 10: exactly 10 SMS go to Firebase", async () => {
        const c = getContainer()
        await updatePhoneSmsSettings(c, "it-admin", { sms_enabled: true, daily_limit: 10, monthly_limit: 300, burst_limit: 1000, per_ip_hour: 100, per_ip_day: 100 }, "it")
        sends = 0
        const results = await Promise.allSettled(Array.from({ length: 30 }, (_, i) =>
          startPhoneSignIn(c, { phone: `+9733600${String(2000 + i)}`, recaptcha: { kind: "enterprise", token: "recaptcha-token-xxxxxxxx", client: "web" } }, { ip: `198.51.100.${i}`, appCheckHeader: APP_CHECK, env: LIVE })))
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10)
        for (const r of results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]) expect(r.reason).toMatchObject({ details: { reason: "sms_daily_limit_reached" } })
        expect(sends).toBe(10)
      })
      it("two parallel sends to one number: the resend cooldown lets exactly one through", async () => {
        const c = getContainer()
        await updatePhoneSmsSettings(c, "it-admin", { sms_enabled: true, daily_limit: 100, monthly_limit: 300 }, "it")
        sends = 0
        const r = await Promise.allSettled([1, 2].map(() => startPhoneSignIn(c, { phone: "+97336003000", recaptcha: { kind: "enterprise", token: "recaptcha-token-xxxxxxxx", client: "web" } }, { ip: "203.0.113.50", appCheckHeader: APP_CHECK, env: LIVE })))
        expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1)
        expect(sends).toBe(1)
      })
    })

    describe("linking rules", () => {
      const R = { recycleAfterDays: 180 }
      const order = async (customerId: string) => {
        const [o] = await getContainer().resolve(Modules.ORDER).createOrders([{ email: "it@example.com", currency_code: "bhd", customer_id: customerId, items: [{ title: "Mug", quantity: 1, unit_price: 2 }] } as any])
        return o.id as string
      }
      const ordersOf = async (customerId: string) => (await getContainer().resolve(Modules.ORDER).listOrders({ customer_id: customerId }, { select: ["id"] })).map((o: any) => o.id)
      const age = async (e164: string, days: number) => {
        const f = await findPhoneMethod(getContainer(), { e164, firebase_uid: null })
        await getContainer().resolve(Modules.AUTH).updateProviderIdentities([{ id: f!.pi.id, user_metadata: { ...f!.pi.user_metadata, phone_verified_at: new Date(Date.now() - days * 86_400_000).toISOString() } }])
      }
      const emailAccount = async (email: string) => {
        const c = getContainer()
        const [cu] = await c.resolve(Modules.CUSTOMER).createCustomers([{ email, has_account: true }])
        await c.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "sedra_email", entity_id: email, user_metadata: { email, email_verified: true } }], app_metadata: { customer_id: cu.id } } as any)
        return cu.id as string
      }

      it("a new number creates one account; the same number signs in to it again; its verification counts for checkout", async () => {
        const c = getContainer()
        const a = await phoneSignIn(c, proof("+97336004001"), R)
        expect(a.outcome).toBe("created")
        const b = await phoneSignIn(c, proof("+97336004001"), R)
        expect(b).toMatchObject({ outcome: "signed_in", customer_id: a.customer_id })
        expect(await customerHasVerifiedPhone(c, a.customer_id)).toBe(true)
        const t = await phoneSignIn(c, proof("+12025550199", { country: "US", test_number: true, production: false }), R)
        expect(await customerHasVerifiedPhone(c, t.customer_id)).toBe(false) // fictional test number
      })
      it("no duplicates: 6 parallel first sign-ins with one number leave it on exactly one account", async () => {
        const c = getContainer()
        const r = await Promise.allSettled(Array.from({ length: 6 }, () => phoneSignIn(c, proof("+97336004002"), R)))
        const ok = r.filter((x) => x.status === "fulfilled").map((x: any) => x.value.customer_id)
        const rows = await c.resolve(Modules.AUTH).listProviderIdentities({ provider: PHONE_PROVIDER, entity_id: "+97336004002" })
        expect(rows).toHaveLength(1)
        const holder = (await findPhoneMethod(c, { e164: "+97336004002", firebase_uid: null }))!.customer_id
        // Winners reached the holder (or created it); losers got phone_race and can retry.
        expect(ok.filter((id) => id !== holder).length).toBeLessThanOrEqual(ok.length - 1)
        for (const x of r.filter((x) => x.status === "rejected") as PromiseRejectedResult[]) expect(x.reason).toMatchObject({ details: { reason: "phone_race" } })
        await expect(phoneSignIn(c, proof("+97336004002"), R)).resolves.toMatchObject({ customer_id: holder })
      })
      it("linking from a signed-in account: no silent merge, the other account and its orders are untouched", async () => {
        const c = getContainer()
        const phoneOnly = await phoneSignIn(c, proof("+97336004003"), R)
        const o1 = await order(phoneOnly.customer_id)
        const emailId = await emailAccount("linker@example.com")
        const o2 = await order(emailId)
        await expect(phoneSignIn(c, proof("+97336004003"), { ...R, linkTo: emailId })).rejects.toMatchObject({ code: "conflict", details: { reason: "phone_in_use" } })
        expect(await ordersOf(phoneOnly.customer_id)).toEqual([o1])
        expect(await ordersOf(emailId)).toEqual([o2])
        // A free number links to the signed-in account; its orders stay where they are.
        const linked = await phoneSignIn(c, proof("+97336004004"), { ...R, linkTo: emailId })
        expect(linked).toMatchObject({ outcome: "linked", customer_id: emailId })
        expect(await ordersOf(emailId)).toEqual([o2])
        await expect(phoneSignIn(c, proof("+97336004004"), R)).resolves.toMatchObject({ customer_id: emailId, outcome: "signed_in" })
      })
      it("recycled number, phone-only account: asks first; a new account leaves the old account and its orders intact", async () => {
        const c = getContainer()
        const old = await phoneSignIn(c, proof("+97336004005"), R)
        const o = await order(old.customer_id)
        await age("+97336004005", 400)
        await expect(phoneSignIn(c, proof("+97336004005"), R)).rejects.toMatchObject({ details: { reason: "phone_reassignment_check", choices: ["continue", "new_account"] } })
        const fresh = await phoneSignIn(c, proof("+97336004005"), { ...R, choice: "new_account" })
        expect(fresh.outcome).toBe("created")
        expect(fresh.customer_id).not.toBe(old.customer_id)
        expect(await ordersOf(old.customer_id)).toEqual([o])
        expect(await ordersOf(fresh.customer_id)).toEqual([])
        expect((await findPhoneMethod(c, { e164: "+97336004005", firebase_uid: null }))!.customer_id).toBe(fresh.customer_id)
      })
      it("recycled number, account with another method: no entry by phone (step-up), but the new holder may start fresh", async () => {
        const c = getContainer()
        const acct = await emailAccount("stepup@example.com")
        await phoneSignIn(c, proof("+97336004006"), { ...R, linkTo: acct })
        await age("+97336004006", 400)
        await expect(phoneSignIn(c, proof("+97336004006"), { ...R, choice: "continue" })).rejects.toMatchObject({ details: { reason: "phone_step_up_required" } })
        const fresh = await phoneSignIn(c, proof("+97336004006"), { ...R, choice: "new_account" })
        expect(fresh.customer_id).not.toBe(acct)
        // The previous owner keeps the account and the email method (no lockout).
        const ais = await c.resolve(Modules.AUTH).listAuthIdentities({ app_metadata: { customer_id: acct } } as any, { relations: ["provider_identities"] })
        expect(ais.flatMap((a: any) => a.provider_identities.map((p: any) => p.provider))).toEqual(["sedra_email"])
      })
      it("a recent owner keeps the number: a dormant check never applies to an active number", async () => {
        const c = getContainer()
        const a = await phoneSignIn(c, proof("+97336004007"), R)
        await age("+97336004007", 10)
        await expect(phoneSignIn(c, proof("+97336004007"), { ...R, choice: "new_account" })).resolves.toMatchObject({ customer_id: a.customer_id, outcome: "signed_in" })
      })
      it("every link, refusal, move and creation is audited (masked number only)", async () => {
        const c = getContainer()
        const acct = await emailAccount("audit@example.com")
        await phoneSignIn(c, proof("+97336004008"), R) // account_created
        await expect(phoneSignIn(c, proof("+97336004008"), { ...R, linkTo: acct })).rejects.toMatchObject({ details: { reason: "phone_in_use" } }) // link_refused
        await phoneSignIn(c, proof("+97336004009"), { ...R, linkTo: acct }) // linked
        await age("+97336004009", 400)
        await expect(phoneSignIn(c, proof("+97336004009"), R)).rejects.toMatchObject({ details: { reason: "phone_step_up_required" } }) // step_up_required
        await phoneSignIn(c, proof("+97336004009"), { ...R, choice: "new_account" }) // retired
        const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`select capability, input_redacted from foulad_audit_log where capability like 'customer.phone.%'`)
        const caps = new Set(rows.map((r: any) => r.capability))
        for (const k of ["customer.phone.account_created", "customer.phone.linked", "customer.phone.link_refused", "customer.phone.retired", "customer.phone.step_up_required"]) expect(caps).toContain(k)
        expect(JSON.stringify(rows)).not.toMatch(/\+9733600400\d/)
      })
    })

    describe("admin controls are platform-admin only", () => {
      const tokenFor = async (platformAdmin: boolean) => {
        const c = getContainer()
        const [u] = await c.resolve(Modules.USER).createUsers([{ email: `${platformAdmin ? "pa" : "staff"}-${Date.now()}@example.com` }])
        if (platformAdmin) await (c.resolve(TENANT_MODULE) as any).createPlatformAdmins({ user_id: u.id })
        const { http } = (c.resolve(ContainerRegistrationKeys.CONFIG_MODULE) as any).projectConfig
        return generateJwtToken({ actor_id: u.id, actor_type: "user", auth_identity_id: "", app_metadata: { user_id: u.id } }, { secret: http.jwtSecret!, expiresIn: "1h" } as any)
      }
      const call = (method: "get" | "post", path: string, token?: string, body?: any) =>
        (api as any)[method](path, ...(method === "post" ? [body ?? {}] : []), { headers: token ? { authorization: `Bearer ${token}` } : {}, validateStatus: () => true })

      it("401 without a session, 403 for a non-platform-admin user, 200 for a platform administrator", async () => {
        expect((await call("get", "/admin/sedra/shopper-phone")).status).toBe(401)
        const staff = await tokenFor(false)
        expect((await call("get", "/admin/sedra/shopper-phone", staff)).status).toBe(403)
        expect((await call("post", "/admin/sedra/shopper-phone/settings", staff, { settings: { sms_enabled: true }, reason: "try" })).status).toBe(403)
        expect((await call("post", "/admin/sedra/shopper-phone/breaker/reset", staff, { reason: "try" })).status).toBe(403)
        const admin = await tokenFor(true)
        const r = await call("get", "/admin/sedra/shopper-phone", admin)
        expect(r.status).toBe(200)
        expect(r.data).toMatchObject({ availability: expect.any(Object), usage: { day: expect.any(Object), month: expect.any(Object) }, estimated_cost: { label: "estimate" } })
        const u = await call("post", "/admin/sedra/shopper-phone/settings", admin, { settings: { daily_limit: 5 }, reason: "integration test" })
        expect(u.status).toBe(200)
        expect(u.data.settings.daily_limit).toBe(5)
      })
      it("the public routes never expose limits or internal reasons", async () => {
        const r = await api.get("/sedra/customer/auth/phone/config?locale=ar-SA")
        expect(r.data).toMatchObject({ default_country: "SA", code_length: 6 })
        expect(r.data).not.toHaveProperty("reasons")
        expect(JSON.stringify(r.data)).not.toMatch(/daily_limit|monthly_limit|sms_enabled/)
      })
    })
  },
})
