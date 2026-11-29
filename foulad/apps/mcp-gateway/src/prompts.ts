/** Reusable merchant workflows (MCP prompts). Each one tells the assistant which Sedra tools to use, in order. */
export const PROMPTS = [
  { name: "business_check", title: "How is my business doing?", description: "Performance this period versus the previous one, and what needs attention today.", arguments: [{ name: "period", description: "today, this_week, this_month, last_month (default this_month)", required: false }] },
  { name: "weekly_report", title: "Weekly business report", description: "A concise weekly report: sales per currency, best sellers, stock risks, payments to collect and website status.", arguments: [] },
  { name: "website_redesign", title: "Redesign my website", description: "Propose and build a professional website draft from the real catalogue, then share a preview for approval.", arguments: [{ name: "style", description: "For example premium, minimal, warm, Ramadan campaign", required: false }] },
  { name: "catalog_cleanup", title: "Improve my product catalogue", description: "Find products with missing photos, descriptions, Arabic text or categories and prepare fixes for review.", arguments: [] },
  { name: "collect_payments", title: "Payments to collect", description: "Unpaid and partly paid orders, cash on delivery and bank transfers to check, with proposals for the owner to record.", arguments: [] },
]

const TEXT: Record<string, (a: Record<string, string>) => string> = {
  business_check: (a) => `Use reports_business_overview with period "${a.period || "this_month"}" for the selected Sedra business. Summarise sales per currency (total, net, paid, outstanding, average order value) with the change against the previous period, then list the attention items with counts. Only use figures Sedra returns; say when something is not available.`,
  weekly_report: () => "Prepare a weekly report for the selected Sedra business: reports_business_overview (period last_7_days), reports_product_performance (last_7_days, limit 5), reports_inventory for low stock, finance_offline_summary (last_7_days) and website_status. Keep currencies separate and do not estimate missing figures. End with three concrete next actions.",
  website_redesign: (a) => `Redesign the selected business's website${a.style ? ` in a "${a.style}" style` : ""}. 1) Read website_schema, website_get (note draft_revision) and catalog_products_search. 2) Propose a plan (theme, colours, typography, sections, animations) and wait for the owner's go-ahead. 3) Apply it with website_apply_template and/or one website_update_draft call (if_revision), using only real products, categories and facts. 4) Create website_preview_link and share it. 5) Ask the owner to publish from the Sedra app (website_publish only creates an approval).`,
  catalog_cleanup: () => "Review the selected business's catalogue with catalog_products_search: list products missing photos, descriptions, Arabic titles or categories. Draft improved English and Arabic descriptions from the existing product information only (never invent claims, ingredients, prices or stock). Show the proposal first; apply approved changes with catalog_products_update using dry_run first.",
  collect_payments: () => "List orders still to be paid with finance_transactions (payment_status not_paid and partially_paid) and the dashboard attention item awaiting_offline_payment. For each, show the outstanding amount and method. If the owner confirms money was received, prepare a payments_record proposal. It is only a proposal: tell the owner to approve it in the Sedra app, where it is recorded under their name.",
}

export function promptMessages(name: string, args: Record<string, string>) {
  const p = PROMPTS.find((x) => x.name === name)
  if (!p) throw new Error(`Unknown prompt ${name}`)
  return { description: p.description, messages: [{ role: "user" as const, content: { type: "text" as const, text: TEXT[name](args) } }] }
}
