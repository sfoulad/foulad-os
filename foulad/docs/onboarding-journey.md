# Merchant onboarding and verification journey (Sedra Apple contract map)

Screen-by-screen mapping of the live API. Full contracts are in [merchant-onboarding.md](merchant-onboarding.md).
TestFlight-first: every implemented step is enabled for authorized test identities in production.

| # | Screen | Call | Branch on |
| --- | --- | --- | --- |
| 1 | Sign in | `POST /auth/apple`, `/auth/google`, `/auth/email/start` then `/auth/email/verify`, `/auth/phone` | 401 / 429 |
| 2 | Where to go | `GET /me` → `routing.route` | `verify_phone`, `pending_invitation`, `invitation_required`, `onboarding`, `onboarding_resume`, `merchant`, `choose_business`, `application_pending`, `not_eligible`, `platform_admin` |
| 3 | Verify mobile | `POST /me/phone { provider: "firebase", id_token }` (test identities: `provider: "dev"` with a fictional number) | `phone_in_use`, `verification_too_old`, `token_reused`, `too_many_attempts`, `provider_not_configured` |
| 4 | Invitation | Email-bound invitations apply automatically; codes via `POST /onboarding/invitation { code }` | `invalid_code`, `invitation_used`, `invitation_already_redeemed`, `invitation_expired`, `invitation_revoked`, `wrong_account` |
| 5 | Registration steps | `GET /onboarding/countries`, `POST /onboarding/draft` (resumable), `GET /onboarding` | `eligibility.reasons[]`, `free_plan` (`qa-test` for test identities) |
| 6 | CR pre-fill (optional) | `POST /onboarding/registry-lookup` | `found` (cached), `not_found`, `unavailable`, `manual_only` (+ `limited_by`) |
| 7 | Create business | `POST /onboarding/provision` (Idempotency-Key, accept_terms 2026-11-29) | `provisioned` / `provisioning` (poll step 5); `idempotency_conflict`, `draft_incomplete`, eligibility reasons |
| 8 | Setup checklist | `GET /businesses/{t}/setup` | `items[].state`, `next_actions[]`, `ready_to_transact`, `commercial.reason` |
| 9 | Verification details | `POST /businesses/{t}/verification` (licence type and number, role, declaration) | `registry`, `checks`, `missing_documents` |
| 10 | Documents | `POST .../verification/documents`, `POST .../documents/{id}/link` | `document_size`, `document_type` |
| 11 | Submit | `POST .../verification/submit` | `verification_incomplete` (`blocking_checks`, e.g. `registration_active`, and `missing_documents`) |
| 12 | Status | `GET .../verification` and notifications `type: business_verification` (deep link `sedra://business/{t}/verification`) | `submitted`, `under_review`, `info_required` (`info_request`), `verified`, `rejected`, `expiring_soon`, `expired`, `suspended`, `revoked` |
| 13 | Selling | Any sale while not allowed → 403 `business_not_verified` / `licence_expired` / `verification_suspended` | `commercial.can_transact` |
| 14 | Team | `team.invitations.create`, which accepts on sign-in | `plan_limit_reached` (`limits.staff`) |
| 15 | Locations and website | `bookings.locations.upsert`, website publish | `plan_limit_reached` (`limits.locations`, `limits.stores`) |

Reviewer screens (Platform Admin: `/admin/verifications*`; QA reviewer, test businesses only: `/qa/verifications*`):
- Decisions: `start_review`, `request_info`, `approve`, `reject`, `suspend`, `revoke`, `reinstate`, `record_registry_evidence`.
- Approval refusals: `registration_not_active`, `registration_not_found`, `renewal_not_evidenced`.
- When third-party registry data is stale, the reviewer checks the OFFICIAL Sijilat portal (or the certificate's
  official QR verification) and records `record_registry_evidence { attested: true, method, reference, status,
  expires_at }`. It is audited and valid for 30 days. An uploaded document alone never overrides the registry.
