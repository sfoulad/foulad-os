# Business OS module boundaries

Commerce is the first domain. Later domains plug in through the **same two
extension contracts**, so AI and humans operate them identically:

1. **Data:** a Medusa module (`src/modules/<domain>`) with its own tables, linked to
   `foulad_tenant` (and to commerce entities where relevant) via module links.
2. **Capabilities:** `defineCapability({ name: "<domain>.<verb>", scope, minRole, action, input, handler })`.
   This automatically yields MCP tools, OpenAPI operations, audit, approval and idempotency.

Events: domains subscribe to Medusa events (`order.placed`, `product.updated`, ...)
and emit their own; long-running integrations use workflows (retries, compensation).
Cloudflare Queues/Workflows are reserved for edge-side fan-out such as webhooks to
third parties and social publishing.

| Domain | Suggested approach |
| --- | --- |
| CRM, customer support | Integrate an established open-source system (e.g. Chatwoot) through a sync module + capabilities |
| Accounting / finance | Sync orders, refunds and payouts to an accounting system (e.g. ERPNext/Odoo/Zoho Books) via workflows; keep Medusa the system of record for commerce |
| Social (Instagram, Reddit), marketing | Edge workers + Queues for publishing; capabilities for drafting and scheduling, approval required for posting |
| GitHub, content management | Integration modules with scoped tokens stored as provider secrets |
| Suppliers, procurement, warehouse | Medusa inventory + stock locations already cover multi-location stock; add a procurement module (POs, suppliers) linked to stock locations |
| Analytics | Read replicas or nightly export to R2/warehouse; never query production from BI tools directly |
| Device management | Extend `foulad_device` (firmware, fleet config) |
| Notifications | Medusa notification module providers (email/SMS/WhatsApp) |
| Business workflows | Medusa workflows + approval requests |

Rule of thumb: **integrate mature open-source products; build Foulad modules only
for the glue and the capabilities.**
