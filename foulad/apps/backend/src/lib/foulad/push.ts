import { specialistForNotification } from "./office"
import { wantsPush } from "./profile"
import http2 from "http2"
import jwt from "jsonwebtoken"
import { APP_ACCESS_MODULE } from "../../modules/app-access"
import { TENANT_MODULE } from "../../modules/tenant"

/**
 * Apple Push Notification service (token-based auth, HTTP/2). Configure:
 * APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY (contents of the .p8), APNS_BUNDLE_ID.
 * Without them, notifications are skipped (logged) and nothing else is affected.
 */
let cached: { token: string; at: number } | null = null

/** Accepts the .p8 as full PEM, as PEM with literal "\\n", or as the bare base64 body (headers omitted). */
export function apnsPrivateKey() {
  const raw = (process.env.APNS_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim()
  if (raw.includes("BEGIN")) return raw
  const body = raw.replace(/\s+/g, "")
  // Wrap the env-supplied body in PEM armour (no key material lives in source).
  const armour = (edge: "BEGIN" | "END") => `-----${edge} ${"PRIVATE"} KEY-----`
  return [armour("BEGIN"), ...(body.match(/.{1,64}/g) ?? []), armour("END")].join("\n")
}

/** Asks APNs to authenticate us using a deliberately invalid device token. 400 BadDeviceToken = key accepted. */
export async function apnsSelfCheck() {
  const fake = "0".repeat(64)
  const out: Record<string, any> = {}
  for (const host of ["api.sandbox.push.apple.com", "api.push.apple.com"]) out[host] = await send(host, fake, { aps: { alert: "check" } })
  return out
}
function providerToken() {
  if (cached && Date.now() - cached.at < 40 * 60e3) return cached.token
  const key = apnsPrivateKey()
  const token = jwt.sign({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }, key, { algorithm: "ES256", header: { alg: "ES256", kid: process.env.APNS_KEY_ID! } })
  cached = { token, at: Date.now() }
  return token
}

export function pushConfigured() {
  return !!(process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_PRIVATE_KEY && process.env.APNS_BUNDLE_ID)
}

function send(host: string, deviceToken: string, payload: object): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve) => {
    const client = http2.connect(`https://${host}`)
    client.on("error", () => resolve({ status: 0, reason: "connect_error" }))
    const req = client.request({
      ":method": "POST", ":path": `/3/device/${deviceToken}`, authorization: `bearer ${providerToken()}`,
      "apns-topic": process.env.APNS_BUNDLE_ID!, "apns-push-type": "alert", "apns-priority": "10", "content-type": "application/json",
    })
    let status = 0, body = ""
    req.on("response", (h) => (status = Number(h[":status"])))
    req.on("data", (d) => (body += d))
    req.on("end", () => { client.close(); resolve({ status, reason: body ? JSON.parse(body).reason : undefined }) })
    req.on("error", () => { client.close(); resolve({ status: 0, reason: "request_error" }) })
    req.end(JSON.stringify(payload))
  })
}

export async function notifyUsers(container: any, userIds: string[], n: { title: string; body: string; data?: Record<string, string> }) {
  // Living Office (additive): the sending specialist's key where known (Sedra-Apple's mapping, office.ts).
  if (n.data && !n.data.specialist) {
    const sp = specialistForNotification(n.data)
    if (sp) n = { ...n, data: { ...n.data, specialist: sp } }
  }
  const logger = container.resolve("logger")
  const ids = [...new Set(userIds)].filter(Boolean)
  if (!ids.length) return { sent: 0 }
  const access = container.resolve(APP_ACCESS_MODULE)
  // Push honours each person's notification preferences; the inbox entry below is always written.
  const pushIds: string[] = []
  for (const id of ids) if (await wantsPush(container, id, n.data?.type ?? "general")) pushIds.push(id)
  const devices = pushConfigured() && pushIds.length ? await access.listPushDevices({ user_id: pushIds, enabled: true }, { take: 500 }) : []
  const delivered = new Set<string>()
  const failed = new Set<string>()
  let sent = 0
  for (const d of devices) {
    const host = d.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com"
    const r = await send(host, d.token, { aps: { alert: { title: n.title, body: n.body }, sound: "default" }, ...(n.data ?? {}) })
    if (r.status === 200) { sent++; delivered.add(d.user_id) }
    else {
      failed.add(d.user_id)
      if (r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered") await access.updatePushDevices({ id: d.id, enabled: false })
      else logger.warn(`[sedra] APNs ${r.status} ${r.reason ?? ""}`)
    }
  }
  if (!pushConfigured()) logger.info(`[sedra] push skipped (APNs not configured): "${n.title}" -> ${ids.length} user(s)`)
  // Inbox: every recipient gets a durable record, independent of push delivery.
  try {
    await access.createAppNotifications(ids.map((user_id) => ({
      user_id, tenant_id: n.data?.tenant_id ?? null, type: n.data?.type ?? "general", title: n.title, body: n.body, data: n.data ?? null,
      push_status: !pushConfigured() ? "not_configured" : delivered.has(user_id) ? "sent" : failed.has(user_id) ? "failed" : "no_device",
    })))
  } catch (e: any) {
    logger.error(`[sedra] notification inbox write failed: ${e?.message ?? e}`)
  }
  return { sent }
}

/** Humans who should hear about a business event: platform admins + tenant managers/owners (+ the vendor's team for vendor events). */
export async function recipientsFor(container: any, tenantId: string, vendorId?: string | null) {
  const tenants = container.resolve(TENANT_MODULE)
  const admins = await tenants.listPlatformAdmins({}, { take: 50 })
  const members = await tenants.listTenantMembers({ tenant_id: tenantId, actor_type: "user", role: ["manager", "owner"] }, { take: 200 })
  return [
    ...admins.map((a: any) => a.user_id),
    ...members.filter((m: any) => !m.vendor_id || (vendorId && m.vendor_id === vendorId)).map((m: any) => m.actor_id),
  ]
}
