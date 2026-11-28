import { deviceRoute } from "../_handler"
/** GET /foulad/devices/config — remote business configuration (never hardware control). */
export const GET = deviceRoute(null, async (_req, device) => ({ code: device.code, status: device.status, display_message: device.config?.display_message ?? null, timezone: "Asia/Bahrain" }))
