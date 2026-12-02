# Customer data retention (D15)

Behind `SEDRA_CUSTOMER_AUTH_V2=1` (daily job `sedra-customer-lifecycle`, `apps/backend/src/jobs/customer-lifecycle.ts`; inert when off).
Constants live in `apps/backend/src/lib/foulad/customer-lifecycle.ts`.

| Data | Rule |
| --- | --- |
| Customer account | Closed after 24 months without a sign-in (`INACTIVE_CLOSE_MONTHS`), 30 days after a notice (`INACTIVE_NOTICE_DAYS`). A sign-in after the notice cancels it. Closing = the customer's own erasure: name, email, phone, addresses and sign-in methods are removed; orders, reservations and payment records stay (law, merchant books). |
| Notice | Sent 30 days before closure through the existing transactional email path, to a VERIFIED email only (an email a sign-in method proved), and recorded (`sedra_closure_notice_at`, audit `customer.lifecycle.closure_notice`). SMS is not used (paid; production SMS is off). An account with no verified email (for example phone only) is not noticed and therefore never closed; it stays until the customer deletes it or the owner approves a channel. |
| Transaction records | Never deleted or anonymised by closure, deletion or the purge: orders, payments, refunds, payment records, invoices and receipts, reservations and the audit entries tied to them. The lifecycle job may write only `customer` (markers), `foulad_audit_log` (customer sign-in entries only) and `foulad_sms_counter`; `assertLifecycleSql` refuses any other table and unit tests prove it. Account closure pseudonymises the customer's own personal fields only. |
| Sign-in security records | Customer sign-in and linking audit entries (masked numbers, reason codes) and SMS counters: purged after 12 months (`SIGN_IN_RECORD_RETENTION_MONTHS`). Other audit entries are not touched by this job. |
| Hold | `SEDRA_RETENTION_HOLD=1` pauses closures and purge platform-wide; `metadata.sedra_retention_hold=true` on a customer exempts that customer. Record the legal or security reason and the owner approval in the hold's ticket before setting either. |
| Marketing | No consent by default (`marketing_consent` false); sign-in never sets it; opt-in is a separate, explicit act. |
| Rights | Access/export `GET /sedra/customer/account/export`, correction `POST .../profile`, deletion `POST .../account/delete`, with a strong sign-in within 10 minutes. |
