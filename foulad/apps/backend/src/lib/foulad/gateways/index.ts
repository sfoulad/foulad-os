import { tap } from "./tap"
import { credimax } from "./credimax"
import { benefit } from "./benefit"
import type { Gateway } from "./types"

export const GATEWAYS: Record<string, Gateway> = { tap, credimax, benefit }
export const gatewayOf = (id: string) => GATEWAYS[id] ?? null
export * from "./types"
