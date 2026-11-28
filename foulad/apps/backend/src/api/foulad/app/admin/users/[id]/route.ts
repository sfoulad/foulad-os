import { Modules } from "@medusajs/framework/utils"
import { appRoute } from "../../../_route"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { TENANT_MODULE } from "../../../../../../modules/tenant"
import { APP_ACCESS_MODULE } from "../../../../../../modules/app-access"

/** GET /sedra/app/admin/users/:id — one person: identities, memberships (with business names), sessions, platform-admin status. */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const s = req.scope as any
  const [user] = await s.resolve(Modules.USER).listUsers({ id: req.params.id }, { take: 1 })
  if (!user) throw new FouladError("not_found", "User not found")
  const tenants = s.resolve(TENANT_MODULE), access = s.resolve(APP_ACCESS_MODULE)
  const [identities, members, admins, sessions] = await Promise.all([
    access.listAppIdentities({ user_id: user.id }, { take: 20 }),
    tenants.listTenantMembers({ actor_type: "user", actor_id: user.id }, { take: 500 }),
    tenants.listPlatformAdmins({ user_id: user.id }, { take: 1 }),
    access.listAppSessions({ user_id: user.id, revoked_at: null }, { take: 100 }),
  ])
  const ts = members.length ? await tenants.listTenants({ id: members.map((m: any) => m.tenant_id) }, { take: 500 }) : []
  return {
    user: {
      id: user.id, email: /@users\.(sedra|foulad-os)\.invalid$/.test(user.email) ? null : user.email,
      name: [user.first_name, user.last_name].filter(Boolean).join(" ") || null, created_at: user.created_at,
      platform_admin: admins.length > 0,
      sign_in: identities.map((i: any) => ({ provider: i.provider, email: i.email, email_verified: i.email_verified, private_relay: i.is_private_relay, last_login_at: i.last_login_at })),
      memberships: members.map((m: any) => {
        const t = ts.find((x: any) => x.id === m.tenant_id)
        return { tenant_id: m.tenant_id, handle: t?.handle ?? null, name: t?.name ?? null, role: m.role, vendor_id: m.vendor_id, since: m.created_at }
      }),
      active_sessions: sessions.filter((x: any) => !String(x.provider).startsWith("rotated:") && new Date(x.expires_at) > new Date()).length,
    },
  }
})
