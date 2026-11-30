import script, {
  APPROVED_MAX, runAndLog, cleanUpBusiness, decideCredential, decideInvitation, decidePerson, noqatArabBackupQaRevocation, type PersonFacts,
} from "../../../migration-scripts/noqat-arab-backup-qa-revocation"
import rerun from "../../../scripts/noqat-arab-backup-qa-revocation-rerun"
import { hashId } from "../qa-metrics-audit"

const P = (email: string | null, o: Partial<PersonFacts> = {}): PersonFacts => ({ account_exists: true, email, flagged: false, qa_session: false, apple_or_google: false, other_real_business: false, ...o })

describe("noqat / arab-backup QA revocation: decisions", () => {
  it("confirms a QA person only on a reserved email with nothing contradicting it", () => {
    expect(decidePerson(P("qa-owner@example.com", { qa_session: true }))).toEqual({ class: "qa", reasons: [], evidence: ["reserved_email", "qa_session"] })
    expect(decidePerson(P("layla@gmail.com")).class).toBe("genuine")
    expect(decidePerson(P("apple.0123@users.sedra.invalid", { apple_or_google: true })).class).toBe("genuine")
    const amb: [PersonFacts, string][] = [
      [P("owner@midad-store.demo"), "legacy_seed_email"], // the seeded demo owner on arab-backup
      [P("layla@gmail.com", { flagged: true }), "email_not_reserved"],
      [P("qa-1@example.com", { apple_or_google: true }), "apple_or_google_sign_in"],
      [P("qa-1@example.com", { other_real_business: true }), "member_of_other_real_business"],
      [P(null, { flagged: true }), "no_email"],
      [P("qa-1@example.com", { account_exists: false }), "account_missing"],
    ]
    for (const [p, reason] of amb) expect(decidePerson(p)).toMatchObject({ class: "ambiguous", reasons: expect.arrayContaining([reason]) })
  })

  it("credentials: QA issuer -> revoke; seats elsewhere -> seat only; protected seat or unclear issuer -> untouched", () => {
    const base = { id: "apic_1", member_id: "tmem_1", status: "active", test_identity: false, qa_session_issued: false, issuer: P("qa@example.com"), seats: [{ tenant_id: "ten_NQ", handle: "noqat" }] }
    expect(decideCredential(base, "ten_NQ")).toMatchObject({ class: "qa", action: "revoke" })
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_AB", handle: "arab-backup" }] }, "ten_NQ").action).toBe("revoke")
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_QS", handle: "qa-shop" }] }, "ten_NQ")).toMatchObject({ action: "remove_seat", reasons: ["seated_on_permanent_qa_business"] })
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_01M8H7213HZ8F8QN21A9WFA61M", handle: "renamed" }] }, "ten_NQ").action).toBe("remove_seat") // qa-sedra-app-1 by id
    // Any other business (a real one, or a non-permanent test business): untouched and ambiguous.
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_OR", handle: "other-shop" }] }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none", reasons: ["seat_on_non_qa_business"] })
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_QX", handle: "qa-temp-1" }, { tenant_id: "ten_QS", handle: "qa-shop" }] }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none" })
    expect(decideCredential({ ...base, seats: [...base.seats, { tenant_id: "ten_FS", handle: "foulad-store" }] }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none", reasons: expect.arrayContaining(["seat_on_protected_business"]) })
    expect(decideCredential({ ...base, status: "revoked" }, "ten_NQ")).toMatchObject({ class: "qa", action: "none" })
    expect(decideCredential({ ...base, issuer: P("layla@gmail.com") }, "ten_NQ")).toMatchObject({ class: "genuine", action: "none" })
    expect(decideCredential({ ...base, test_identity: true, issuer: P("layla@gmail.com") }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none" })
    expect(decideCredential({ ...base, issuer: P("owner@midad-store.demo") }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none" })
    expect(decideCredential({ ...base, issuer: null, test_identity: true }, "ten_NQ")).toMatchObject({ class: "qa", action: "revoke" })
    expect(decideCredential({ ...base, issuer: null }, "ten_NQ")).toMatchObject({ class: "ambiguous", action: "none" })
  })

  it("invitations: reserved invitee AND confirmed QA inviter only", () => {
    expect(decideInvitation({ id: "i", invitee_email: "team-9@example.com", inviter: P("qa@example.com") }).class).toBe("qa")
    expect(decideInvitation({ id: "i", invitee_email: null, inviter: P("qa@example.com") }).class).toBe("ambiguous")
    expect(decideInvitation({ id: "i", invitee_email: "sara@gmail.com", inviter: P("qa@example.com") }).class).toBe("ambiguous")
    expect(decideInvitation({ id: "i", invitee_email: "team-9@example.com", inviter: P("owner@midad-store.demo") }).class).toBe("ambiguous")
    expect(decideInvitation({ id: "i", invitee_email: "team-9@example.com", inviter: null }).class).toBe("ambiguous")
    expect(decideInvitation({ id: "i", invitee_email: "sara@gmail.com", inviter: P("layla@gmail.com") }).class).toBe("genuine")
  })

  it("approved bounds are the #82 report's confirmed QA counts; seat-only removals have their own cap", () => {
    expect(APPROVED_MAX).toEqual({
      noqat: { owner_seats: 1, team_seats: 123, invitations: 109, credentials: 1, credential_seats: 1 },
      "arab-backup": { owner_seats: 1, team_seats: 0, invitations: 0, credentials: 1, credential_seats: 1 },
    })
  })
})

/** In-memory fake of the tables the script reads and writes; transactions snapshot and restore on rollback. */
function fakeDb() {
  const state: any = {
    tenants: [
      { id: "ten_NQ", handle: "noqat", status: "active", settings: {}, domains: { hosts: ["noqat.example.org"] } },
      { id: "ten_AB", handle: "arab-backup", status: "active", settings: {}, domains: { hosts: [] } },
      { id: "ten_FS", handle: "foulad-store", status: "active", settings: {}, domains: { hosts: [] } },
      { id: "ten_QS", handle: "qa-shop", status: "active", settings: { test_business: true }, domains: { hosts: [] } },
      { id: "ten_OR", handle: "other-shop", status: "active", settings: {}, domains: { hosts: [] } },
    ],
    people: {
      u_qa_owner: P("qa-owner@example.com", { qa_session: true }), u_qa_t1: P("team-1@example.com"), u_qa_t2: P("team-2@example.test", { flagged: true }),
      u_gen: P("layla.real@gmail.com"), u_flag: P("sara.real@gmail.com", { flagged: true }), u_apple: P("qa-apple@example.com", { apple_or_google: true }),
      u_demo: P("owner@midad-store.demo"), u_qa_ab: P("qa-ab@example.com"), u_fs_owner: P("owner.real@gmail.com"), u_qs: P("qa-shop@example.com"),
    },
    members: [
      ["m1", "ten_NQ", "user", "u_qa_owner", "owner"], ["m2", "ten_NQ", "user", "u_qa_t1", "manager"], ["m3", "ten_NQ", "user", "u_qa_t2", "viewer"],
      ["m4", "ten_NQ", "user", "u_gen", "operator"], ["m5", "ten_NQ", "user", "u_flag", "viewer"], ["m6", "ten_NQ", "user", "u_apple", "viewer"],
      ["m7", "ten_AB", "user", "u_demo", "owner"], ["m8", "ten_AB", "user", "u_qa_ab", "owner"],
      ["m9", "ten_FS", "user", "u_fs_owner", "owner"], ["m10", "ten_QS", "user", "u_qs", "owner"],
      ["c1", "ten_NQ", "api_client", "apic_qa_nq", "manager"], ["c2", "ten_NQ", "api_client", "apic_gen", "manager"],
      ["c3", "ten_NQ", "api_client", "apic_multi", "manager"], ["c3b", "ten_QS", "api_client", "apic_multi", "manager"],
      ["c4", "ten_NQ", "api_client", "apic_prot", "manager"], ["c4b", "ten_FS", "api_client", "apic_prot", "manager"],
      ["c7", "ten_NQ", "api_client", "apic_other", "manager"], ["c7b", "ten_OR", "api_client", "apic_other", "manager"],
      ["c5", "ten_AB", "api_client", "apic_qa_ab", "manager"], ["c6", "ten_AB", "api_client", "apic_gen_ab", "manager"],
    ].map(([id, tenant_id, actor_type, actor_id, role]) => ({ id, tenant_id, actor_type, actor_id, role, deleted_at: null })),
    clients: [
      { id: "apic_qa_nq", status: "active", test_identity: false, issuer: "u_qa_owner", scopes: { pending: { x: 1 } } },
      { id: "apic_gen", status: "active", test_identity: false, issuer: "u_gen", scopes: {} },
      { id: "apic_multi", status: "active", test_identity: true, issuer: "u_qa_t1", scopes: {} },
      { id: "apic_prot", status: "active", test_identity: true, issuer: "u_qa_t2", scopes: {} },
      { id: "apic_other", status: "active", test_identity: true, issuer: "u_qa_t1", scopes: {} },
      { id: "apic_qa_ab", status: "active", test_identity: true, issuer: "u_qa_ab", scopes: {} },
      { id: "apic_gen_ab", status: "revoked", test_identity: false, issuer: "u_gen", scopes: {} },
    ],
    invitations: [
      ["inv_qa1", "ten_NQ", "team-5@example.com", "u_qa_owner", "pending"], ["inv_qa2", "ten_NQ", "team-6@example.com", "u_qa_t1", "pending"],
      ["inv_amb", "ten_NQ", null, "u_qa_owner", "pending"], ["inv_gen", "ten_NQ", "new.person@gmail.com", "u_gen", "pending"],
      ["inv_acc", "ten_NQ", "team-1@example.com", "u_qa_owner", "accepted"], ["inv_ab", "ten_AB", "team-7@example.com", "u_demo", "pending"],
      ["inv_qs", "ten_QS", "team-8@example.com", "u_qs", "pending"],
    ].map(([id, tenant_id, email, invited_by, status]) => ({ id, tenant_id, email, invited_by, status })),
    audit: [] as any[],
  }
  const sql: string[] = []
  const events: string[] = []
  const personRow = (uid: string | null) => {
    const p = uid ? state.people[uid] : null
    return p ? { ...p } : { account_exists: false, email: null, flagged: false, qa_session: false, apple_or_google: false, other_real_business: false }
  }
  const live = (m: any) => m.deleted_at === null
  const handleOf = (tid: string) => state.tenants.find((t: any) => t.id === tid)?.handle
  const raw = async (q: string, b: any[] = []) => {
    sql.push(q)
    if (/^\s*delete\b/i.test(q) || /\btruncate\b|\bdrop\b/i.test(q)) throw new Error("no deletes allowed")
    if (/^(set |savepoint|release savepoint|rollback to savepoint)/.test(q.trim())) return { rows: [] }
    if (/from foulad_tenant where handle = \?/.test(q)) return { rows: state.tenants.filter((t: any) => t.handle === b[0]) }
    if (/from foulad_tenant_member m\s+where m.tenant_id = \? and m.actor_type = 'user'/.test(q))
      return { rows: state.members.filter((m: any) => live(m) && m.tenant_id === b[0] && m.actor_type === "user").map((m: any) => ({ id: m.id, actor_id: m.actor_id, role: m.role, ...personRow(m.actor_id) })) }
    if (/join foulad_api_client ac/.test(q))
      return { rows: state.members.filter((m: any) => live(m) && m.tenant_id === b[0] && m.actor_type === "api_client").map((m: any) => {
        const c = state.clients.find((x: any) => x.id === m.actor_id)
        return { member_id: m.id, id: c.id, status: c.status, test_identity: c.test_identity, qa_session_issued: false, issuer_id: c.issuer, ...personRow(c.issuer) }
      }) }
    if (/m.actor_id in \(/.test(q)) return { rows: state.members.filter((m: any) => live(m) && m.actor_type === "api_client" && b.includes(m.actor_id)).map((m: any) => ({ actor_id: m.actor_id, tenant_id: m.tenant_id, handle: handleOf(m.tenant_id) })) }
    if (/from foulad_invitation i\s+where i.tenant_id = \?/.test(q))
      return { rows: state.invitations.filter((i: any) => i.tenant_id === b[0] && i.status === "pending").map((i: any) => ({ id: i.id, invitee_email: i.email, invited_by: i.invited_by, ...personRow(i.invited_by) })) }
    if (/status <> 'pending'/.test(q)) return { rows: [{ n: state.invitations.filter((i: any) => i.tenant_id === b[0] && i.status !== "pending").length }] }
    if (/^update foulad_tenant_member/.test(q)) {
      const m = state.members.find((x: any) => x.id === b[0] && x.tenant_id === b[1] && live(x))
      if (m) m.deleted_at = "now"
      return { rowCount: m ? 1 : 0, rows: [] }
    }
    if (/^update foulad_api_client/.test(q)) {
      const c = state.clients.find((x: any) => x.id === b[0] && x.status === "active")
      if (c) { c.status = "revoked"; if (c.scopes.pending) c.scopes = { ...c.scopes, pending: null } }
      return { rowCount: c ? 1 : 0, rows: [] }
    }
    if (/^update foulad_invitation/.test(q)) {
      const i = state.invitations.find((x: any) => x.id === b[0] && x.tenant_id === b[1] && x.status === "pending")
      if (i) i.status = "revoked"
      return { rowCount: i ? 1 : 0, rows: [] }
    }
    if (/^\s*insert into foulad_audit_log/.test(q)) { state.audit.push({ tenant_id: b[2], capability: b[3], input: JSON.parse(b[6]) }); return { rows: [] } }
    if (/to_regclass/.test(q)) return { rows: [{ present: true }] }
    if (/from "order" o/.test(q)) return { rows: [{ total: 12, open: 1, last: new Date("2026-11-01") }] }
    if (/join customer cu/.test(q)) return { rows: b[0] === "ten_NQ" ? [{ email: "c1@gmail.com", has_account: true, flagged: false }, { email: "c2@example.com", has_account: true, flagged: false }] : [] }
    if (/from foulad_domain/.test(q)) return { rows: b[0] === "ten_NQ" ? [{ hostname: "shop.noqat.com", kind: "custom", status: "active", is_primary: true }] : [] }
    if (/select count\(\*\)::int as n from foulad_tenant_foulad_tenant_sales_channel/.test(q)) return { rows: [{ n: 1 }] }
    if (/foulad_tenant_foulad_tenant_api_key_api_key l join api_key/.test(q)) return { rows: [{ n: 1 }] }
    throw new Error(`unexpected sql: ${q.slice(0, 80)}`)
  }
  const pg = {
    transaction: async () => {
      const snap = JSON.stringify(state)
      events.push("begin")
      return {
        raw,
        commit: async () => { events.push("commit") },
        rollback: async () => { events.push("rollback"); const s = JSON.parse(snap); for (const k of Object.keys(s)) state[k] = s[k] },
      }
    },
  }
  const container = (logger?: any) => ({ resolve: (k: string) => (k === "logger" ? logger : pg) })
  return { state, sql, events, pg, container }
}

const APPLY = { apply: true } as const
const WRITE = /^\s*(update|insert)\b/i

describe("noqat / arab-backup QA revocation: run", () => {
  it("plans by default: read-only transaction, nothing changes", async () => {
    const db = fakeDb()
    const before = JSON.stringify(db.state)
    const r = await noqatArabBackupQaRevocation(db.container())
    expect(JSON.stringify(db.state)).toBe(before)
    expect(db.sql.filter((q) => WRITE.test(q))).toEqual([])
    expect(db.sql[0]).toBe("set transaction read only")
    expect(db.events.filter((e) => e === "commit")).toEqual([])
    expect(r.businesses[0]).toMatchObject({ handle: "noqat", dry_run: true, ownerless: true, planned: { owner_seats: 1, team_seats: 2, invitations: 2, credentials: 1, credential_seats: 1 } })
    expect(r.businesses[0].refused).toBeUndefined()
    expect(r.businesses[1]).toMatchObject({ handle: "arab-backup", ownerless: false, owners_remaining: { genuine: 0, qa: 0, ambiguous: 1 }, planned: { owner_seats: 1, team_seats: 0, invitations: 0, credentials: 1, credential_seats: 0 } })
    expect(r.readiness[0]).toMatchObject({ as_of: "current_state (plan only, nothing changed)" })
  })

  it("revokes confirmed QA only, soft-removes seats, never deletes and never touches other businesses", async () => {
    const db = fakeDb()
    const audits: any[] = []
    const r = await noqatArabBackupQaRevocation(db.container(), { ...APPLY, insertAudit: async (_t, row) => { audits.push(row) } })
    const nq = r.businesses[0], ab = r.businesses[1]
    expect(nq.applied).toEqual({ owner_seats_removed: 1, team_seats_removed: 2, credentials_revoked: 1, credential_seats_removed: 1, invitations_revoked: 2, audit_rows: 7 })
    expect(ab.applied).toEqual({ owner_seats_removed: 1, team_seats_removed: 0, credentials_revoked: 1, credential_seats_removed: 0, invitations_revoked: 0, audit_rows: 2 })
    expect(nq.ownerless).toBe(true)
    expect(audits.filter((a) => a.input_redacted.role === "owner" && a.tenant_id === "ten_NQ").map((a) => a.result_summary.ownerless)).toEqual([true])
    const m = (id: string) => db.state.members.find((x: any) => x.id === id)
    // Removed (soft): QA owner, QA team, the QA credential's noqat seat (credential seated on qa-shop too), arab-backup QA owner.
    for (const id of ["m1", "m2", "m3", "c3", "m8"]) expect(m(id).deleted_at).toBe("now")
    // Untouched: genuine, ambiguous, the seeded demo owner, other businesses' seats, revoked/credential seats kept.
    for (const id of ["m4", "m5", "m6", "m7", "m9", "m10", "c1", "c2", "c3b", "c4", "c4b", "c5", "c6", "c7", "c7b"]) expect(m(id).deleted_at).toBeNull()
    expect(db.state.members).toHaveLength(20)
    const c = (id: string) => db.state.clients.find((x: any) => x.id === id)
    expect(c("apic_qa_nq")).toMatchObject({ status: "revoked", scopes: { pending: null } })
    expect(c("apic_qa_ab").status).toBe("revoked")
    for (const id of ["apic_gen", "apic_multi", "apic_prot", "apic_other"]) expect(c(id).status).toBe("active")
    const inv = Object.fromEntries(db.state.invitations.map((i: any) => [i.id, i.status]))
    expect(inv).toEqual({ inv_qa1: "revoked", inv_qa2: "revoked", inv_amb: "pending", inv_gen: "pending", inv_acc: "accepted", inv_ab: "pending", inv_qs: "pending" })
    // Writes only on the clean-up tables, scoped to noqat / arab-backup; never a delete; never customers or orders.
    const writes = db.sql.filter((q) => WRITE.test(q))
    expect(writes.every((q) => /^update (foulad_tenant_member|foulad_api_client|foulad_invitation) /.test(q))).toBe(true)
    expect(db.sql.some((q) => /^\s*delete\b/i.test(q))).toBe(false)
    expect(audits.every((a) => ["ten_NQ", "ten_AB"].includes(a.tenant_id) && a.channel === "migration.qa" && a.actor_id.startsWith("migration:"))).toBe(true)
    expect(audits.map((a) => a.capability).sort()).toEqual(["api_clients.revoke", "api_clients.revoke", "team.invitations.revoke", "team.invitations.revoke", "team.members.remove", "team.members.remove", "team.members.remove", "team.members.remove", "team.members.remove"])
    // Ambiguous items are reported with hashes and reasons.
    expect(nq.ambiguous!.team_members.map((x) => x.hash).sort()).toEqual([hashId("u_apple"), hashId("u_flag")].sort())
    expect(nq.ambiguous!.credentials).toEqual([{ hash: hashId("apic_prot"), reasons: ["seat_on_protected_business"] }, { hash: hashId("apic_other"), reasons: ["seat_on_non_qa_business"] }])
    expect(nq.ambiguous!.invitations).toEqual([{ hash: hashId("inv_amb"), reasons: ["no_invitee_email"] }])
    expect(ab.ambiguous!.owners).toEqual([{ hash: hashId("u_demo"), reasons: ["legacy_seed_email"] }])
    expect(ab.ambiguous!.invitations).toEqual([{ hash: hashId("inv_ab"), reasons: ["inviter_ambiguous", "inviter_legacy_seed_email"] }])
    expect(r.readiness[0]).toMatchObject({ as_of: "after_changes", people: { owners: { total: 0 } }, customers: { total: 2, genuine: 1, qa: 1 }, orders: { open: 1 }, domains: { website_domains: 1, legacy_host_hints: 1 }, publishable_keys_active: 1 })
  })

  it("is idempotent: a second run changes nothing and writes no audit rows", async () => {
    const db = fakeDb()
    await noqatArabBackupQaRevocation(db.container(), { ...APPLY, insertAudit: async () => undefined })
    const after = JSON.stringify(db.state)
    const audits: any[] = []
    const r = await noqatArabBackupQaRevocation(db.container(), { ...APPLY, insertAudit: async (_t, row) => { audits.push(row) } })
    expect(JSON.stringify(db.state)).toBe(after)
    expect(audits).toEqual([])
    for (const b of r.businesses) expect(b.applied).toEqual({ owner_seats_removed: 0, team_seats_removed: 0, credentials_revoked: 0, credential_seats_removed: 0, invitations_revoked: 0, audit_rows: 0 })
  })

  it("changes nothing for a business with more confirmed QA items than approved (seat-only removals capped separately)", async () => {
    const db = fakeDb()
    const before = JSON.stringify(db.state.members)
    const max = { noqat: { ...APPROVED_MAX.noqat, credential_seats: 0 } }
    const r = await cleanUpBusiness(db.pg, "noqat", { ...APPLY, max, insertAudit: async () => undefined })
    expect(r).toMatchObject({ refused: "more_than_approved", untouched: { over_bound: ["credential_seats"] } })
    expect(JSON.stringify(db.state.members)).toBe(before)
    expect(db.events.at(-1)).toBe("rollback")
  })

  it("is atomic per business: a failing audit insert leaves that business unchanged", async () => {
    const db = fakeDb()
    const before = JSON.stringify(db.state)
    await expect(cleanUpBusiness(db.pg, "noqat", { ...APPLY, insertAudit: async () => { throw new Error("audit down") } })).rejects.toThrow("audit down")
    expect(JSON.stringify(db.state)).toBe(before)
  })

  it("refuses any handle outside noqat / arab-backup", async () => {
    const db = fakeDb()
    expect(await cleanUpBusiness(db.pg, "foulad-store" as any)).toMatchObject({ refused: "protected_or_qa_business" })
    expect(db.sql).toEqual([])
  })

  it("the run-once script and its re-run are PLAN ONLY, with the PLAN marker, aggregates and hashes only; never fail a deploy", async () => {
    const lines: string[] = []
    const logger = { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(`WARN ${m}`) }
    const db = fakeDb()
    const before = JSON.stringify(db.state)
    await script({ container: db.container(logger) as any })
    await rerun({ container: db.container(logger), args: [] } as any)
    expect(JSON.stringify(db.state)).toBe(before)
    expect(db.sql.filter((q) => WRITE.test(q))).toEqual([])
    expect(db.events.filter((e) => e === "commit")).toEqual([])
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every((l) => l.replace(/^WARN /, "").startsWith("[sedra] PLAN noqat/arab-backup"))).toBe(true)
    expect(lines.filter((l) => / (noqat|arab-backup) \(plan only, nothing changed\): /.test(l))).toHaveLength(4)
    const text = lines.join("\n")
    expect(text).not.toContain("APPLY")
    for (const raw of ["@example.com", "@gmail.com", ".demo", "u_qa_owner", "apic_qa_nq", "ten_NQ", "inv_qa1", "shop.noqat.com"]) expect(text).not.toContain(raw)
    // The follow-up apply script uses runAndLog(container, { apply: true }) and the APPLY marker.
    const applied: string[] = []
    await runAndLog(db.container({ info: (m: string) => applied.push(m), warn: (m: string) => applied.push(m) }), APPLY)
    expect(applied.every((l) => l.startsWith("[sedra] APPLY noqat/arab-backup"))).toBe(true)
    const broken = { resolve: (k: string) => (k === "logger" ? logger : { transaction: async () => { throw new Error("db down") } }) }
    await expect(script({ container: broken as any })).resolves.toBeUndefined()
  })
})
