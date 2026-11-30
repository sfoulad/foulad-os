import { DEVICE_MODULE } from "../../modules/device"

/**
 * Vending machines (devices) each get a zero-cost "Vend at <code>" shipping option on their own stock location. It
 * fulfils device sales only, so it must never be offered as web delivery or pickup (SFX-09). The device records are the
 * source of truth: each device keeps the id of its option in `config.shipping_option_id`.
 */
export async function deviceOptionIds(container: any, tenantId: string): Promise<string[]> {
  const devices = await container.resolve(DEVICE_MODULE).listDevices({ tenant_id: tenantId }, { take: 1000, select: ["id", "config"] })
  return (devices as any[]).map((d) => d.config?.shipping_option_id).filter((id): id is string => typeof id === "string" && id.length > 0)
}

/** The options a web shopper can choose: everything enabled except device options. */
export function webDeliveryOptions<T extends { id: string; enabled?: boolean }>(options: T[], deviceIds: Iterable<string>): T[] {
  const exclude = new Set(deviceIds)
  return options.filter((o) => o.enabled && !exclude.has(o.id))
}
