/**
 * Catalog of payment gateways a business can connect for its OWN commerce payments. The app renders the
 * connection form from `fields` (metadata-driven); secret fields are write-only.
 *
 * integration: "available"  – usable now (sandbox)
 *              "planned"    – credentials can be stored and checked for shape, but Sedra cannot process
 *                             payments with it yet, so it cannot be enabled
 * No gateway is assumed to support split payments; marketplace payouts are reported, not split.
 */
export type ProviderField = {
  key: string
  label: { en: string; ar: string }
  secret: boolean
  required: boolean
  pattern?: string
  sandbox_pattern?: string
  help?: { en: string; ar: string }
}
export type ProviderDef = {
  id: string
  name: string
  country: string[]
  currencies: string[]
  methods: string[]
  integration: "available" | "planned"
  modes: Array<"sandbox" | "live">
  needs_account: boolean
  medusa_provider_id: string | null
  supports: { refunds: boolean; partial_refunds: boolean; webhooks: boolean; saved_cards: boolean; split_payments: false }
  fields: ProviderField[]
  note?: string
}

const f = (key: string, en: string, ar: string, secret: boolean, required = true, extra: Partial<ProviderField> = {}): ProviderField => ({ key, label: { en, ar }, secret, required, ...extra })

export const PROVIDERS: ProviderDef[] = [
  {
    id: "sedra_sandbox", name: "Sedra sandbox", country: ["*"], currencies: ["*"], methods: ["test"], integration: "available",
    modes: ["sandbox"], needs_account: false, medusa_provider_id: "pp_sedra_sandbox",
    supports: { refunds: true, partial_refunds: true, webhooks: true, saved_cards: false, split_payments: false },
    fields: [], note: "Platform test provider for development and automated tests. No account or credentials needed; never moves money.",
  },
  {
    id: "tap", name: "Tap Payments", country: ["BH", "SA", "AE", "KW", "QA", "OM"], currencies: ["BHD", "SAR", "AED", "KWD", "QAR", "OMR", "USD"],
    methods: ["card", "benefit", "apple_pay"], integration: "planned", modes: ["sandbox", "live"], needs_account: true, medusa_provider_id: null,
    supports: { refunds: true, partial_refunds: true, webhooks: true, saved_cards: true, split_payments: false },
    fields: [
      f("secret_key", "Secret key", "المفتاح السري", true, true, { pattern: "^sk_(test|live)_[A-Za-z0-9]{8,}$", sandbox_pattern: "^sk_test_" }),
      f("publishable_key", "Publishable key", "المفتاح العام", false, true, { pattern: "^pk_(test|live)_[A-Za-z0-9]{8,}$", sandbox_pattern: "^pk_test_" }),
      f("merchant_id", "Merchant ID", "رقم التاجر", false, false, { pattern: "^[0-9]{3,20}$" }),
    ],
  },
  {
    id: "benefit", name: "BENEFIT Payment Gateway", country: ["BH"], currencies: ["BHD"], methods: ["debit_card"], integration: "planned",
    modes: ["sandbox", "live"], needs_account: true, medusa_provider_id: null,
    supports: { refunds: true, partial_refunds: true, webhooks: false, saved_cards: false, split_payments: false },
    fields: [
      f("tranportal_id", "Tranportal ID", "معرف ترانسبورتال", false, true, { pattern: "^[A-Za-z0-9]{3,40}$" }),
      f("tranportal_password", "Tranportal password", "كلمة مرور ترانسبورتال", true),
      f("resource_key", "Terminal resource key", "مفتاح المورد", true, true, { pattern: "^[A-Za-z0-9]{16,64}$" }),
    ],
    note: "Field names follow the BENEFIT merchant kit and will be confirmed against the provider's sandbox documentation.",
  },
  {
    id: "credimax", name: "CrediMax", country: ["BH"], currencies: ["BHD", "USD"], methods: ["card"], integration: "planned",
    modes: ["sandbox", "live"], needs_account: true, medusa_provider_id: null,
    supports: { refunds: true, partial_refunds: true, webhooks: true, saved_cards: false, split_payments: false },
    fields: [
      f("merchant_id", "Merchant ID", "رقم التاجر", false, true, { pattern: "^[A-Za-z0-9]{3,40}$" }),
      f("api_password", "API password", "كلمة مرور الواجهة", true),
      f("gateway_host", "Gateway host", "عنوان البوابة", false, false, { pattern: "^[a-z0-9.-]+\\.[a-z]{2,}$" }),
    ],
    note: "Field names will be confirmed against the provider's sandbox documentation.",
  },
]

export const providerOf = (id: string) => PROVIDERS.find((p) => p.id === id)

/** Public form metadata (no internal fields). */
export const catalog = () =>
  PROVIDERS.map(({ medusa_provider_id: _m, ...p }) => ({
    ...p,
    fields: p.fields.map(({ sandbox_pattern: _s, ...x }) => x),
  }))
