export type FouladErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "tenant_forbidden"
  | "tenant_required"
  | "invalid_input"
  | "not_found"
  | "rate_limited"
  | "idempotency_key_required"
  | "idempotency_conflict"
  | "conflict"
  | "internal"

const STATUS: Record<FouladErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  tenant_forbidden: 403,
  tenant_required: 400,
  invalid_input: 400,
  not_found: 404,
  rate_limited: 429,
  idempotency_key_required: 400,
  idempotency_conflict: 409,
  conflict: 409,
  internal: 500,
}

/** Predictable, machine-readable error used across REST, MCP and devices. */
export class FouladError extends Error {
  code: FouladErrorCode
  status: number
  details?: unknown
  constructor(code: FouladErrorCode, message: string, details?: unknown) {
    super(message)
    this.code = code
    this.status = STATUS[code]
    this.details = details
  }
  toJSON() {
    return { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) }
  }
}
