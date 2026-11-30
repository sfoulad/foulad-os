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
  | "not_a_member"
  | "internal"
  | "unavailable"
  | "report_window_too_large"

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
  not_a_member: 403,
  internal: 500,
  unavailable: 503,
  report_window_too_large: 422,
}

/** Short user-facing titles per stable code (the message carries specifics). Additive field: error.user_message. */
export const USER_MESSAGE: Record<FouladErrorCode, { en: string; ar: string }> = {
  unauthenticated: { en: "Please sign in again", ar: "يرجى تسجيل الدخول مرة أخرى" },
  forbidden: { en: "You do not have permission to do this", ar: "ليست لديك صلاحية للقيام بذلك" },
  tenant_forbidden: { en: "You do not have access to this business", ar: "ليست لديك صلاحية الوصول إلى هذا النشاط التجاري" },
  tenant_required: { en: "Choose a business first", ar: "اختر نشاطًا تجاريًا أولًا" },
  invalid_input: { en: "Some details are missing or invalid", ar: "بعض البيانات ناقصة أو غير صحيحة" },
  not_found: { en: "Not found", ar: "غير موجود" },
  rate_limited: { en: "Too many requests. Try again shortly", ar: "طلبات كثيرة. حاول مرة أخرى بعد قليل" },
  idempotency_key_required: { en: "The app needs an update to do this", ar: "يحتاج التطبيق إلى تحديث للقيام بذلك" },
  idempotency_conflict: { en: "This request was already used with different details", ar: "تم استخدام هذا الطلب سابقًا ببيانات مختلفة" },
  conflict: { en: "This cannot be done in the current state", ar: "لا يمكن تنفيذ ذلك في الحالة الحالية" },
  not_a_member: { en: "You are not a team member of this business", ar: "لست عضوًا في فريق هذا النشاط التجاري" },
  internal: { en: "Something went wrong. Try again", ar: "حدث خطأ. حاول مرة أخرى" },
  unavailable: { en: "This is temporarily unavailable. Try again shortly", ar: "هذا غير متاح مؤقتًا. حاول مرة أخرى بعد قليل" },
  report_window_too_large: { en: "Choose a shorter period", ar: "اختر فترة أقصر" },
}

/**
 * Stable code for an error thrown by the commerce engine (MedusaError `type`) inside a capability. Business-rule
 * outcomes keep a business code so they are never reported as server errors: not_found -> not_found,
 * invalid_data -> invalid_input, conflict / duplicate_error / not_allowed -> conflict (409, "cannot be done in the
 * current state"). Anything else is internal.
 */
export function codeForEngineErrorType(type: unknown): FouladErrorCode {
  switch (type) {
    case "not_found": return "not_found"
    case "invalid_data": return "invalid_input"
    case "conflict":
    case "duplicate_error":
    case "not_allowed": return "conflict"
    default: return "internal"
  }
}

/**
 * More specific titles for some details.reason values; they take precedence over the code's title. A suspended
 * business is not a permission problem, so it must not read "You do not have permission to do this".
 */
export const REASON_USER_MESSAGE: Record<string, { en: string; ar: string }> = {
  business_suspended: { en: "This business is suspended. Changes are disabled until it is reactivated", ar: "هذا النشاط التجاري موقوف. التعديلات معطلة حتى تتم إعادة تفعيله" },
  delivery_option_unavailable: { en: "This delivery option is no longer available. Please choose another.", ar: "خيار التوصيل هذا لم يعد متاحًا. يرجى اختيار خيار آخر." },
  // Checkout authentication policy (ADR 0016). The checkout copy (checkout-policy.ts CHECKOUT_AUTH_COPY) uses these
  // same texts; contact_unverified there also names the methods that are operational.
  no_eligible_sign_in_method: { en: "You can't require customers to sign in yet: no eligible sign-in method (email code, Google or Apple) is available for customers. Guest checkout stays on.", ar: "لا يمكنك اشتراط تسجيل دخول العملاء بعد: لا توجد طريقة دخول مؤهلة (رمز البريد أو Google أو Apple) متاحة للعملاء. يبقى الشراء كضيف مفعّلًا." },
  sign_in_unavailable: { en: "This store requires a verified account to order, and account verification isn't available right now. Please contact the store.", ar: "يتطلب هذا المتجر حسابًا موثّقًا لإتمام الطلب، وتوثيق الحساب غير متاح حاليًا. يرجى التواصل مع المتجر." },
  contact_unverified: { en: "Verify your email or phone number to place your order.", ar: "أكّد بريدك الإلكتروني أو رقم هاتفك لإتمام طلبك." },
}

/** Predictable, machine-readable error used across REST, MCP and devices. */
export class FouladError extends Error {
  code: FouladErrorCode
  status: number
  details?: unknown
  /** A specific en/ar user message for this error; defaults to the per-code title. */
  userMessage?: { en: string; ar: string }
  constructor(code: FouladErrorCode, message: string, details?: unknown, userMessage?: { en: string; ar: string }) {
    super(message)
    this.code = code
    this.status = STATUS[code]
    this.details = details
    this.userMessage = userMessage
  }
  toJSON() {
    // An error's own en/ar message first, then the per-reason one, then the per-code title.
    const reason = (this.details as { reason?: unknown } | undefined)?.reason
    const specific = typeof reason === "string" && Object.prototype.hasOwnProperty.call(REASON_USER_MESSAGE, reason) ? REASON_USER_MESSAGE[reason] : undefined
    return { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}), user_message: this.userMessage ?? specific ?? USER_MESSAGE[this.code] }
  }
}
