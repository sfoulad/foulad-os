# Reviewer test environment (proposal, needs owner approval)

Anthropic's Verified review needs a standard test account with sample data. Credentials are sent by email when
reviewers ask, never put in the portal.

## Proposal

- **Business:** the existing isolated QA business `qa-shop` ("QA Shop (automated tests)"). It is already a test
  business: hidden from the public, excluded from reports, sandbox payments only, and isolated from real
  businesses. It has sample products, orders and a website. No new demo business is created (owner rule).
- **Reviewer identity:** a mailbox Foulad controls, for example `connector-review@sedra.one`, made **owner** of
  `qa-shop` through an ordinary team invitation. Owner role is needed because only owners can connect an assistant.
  The reviewer signs in with Google (a Google account on that mailbox) or with an email code (only if email delivery
  is configured).
- **Limits:** the reviewer sees only `qa-shop`. Sensitive actions become approvals that the reviewer can see and
  approve in the Sedra app (TestFlight) if needed. Sandbox payments cannot move money.
- **After review:** remove the reviewer's membership, or keep it for future re-reviews.

## Decisions needed

1. Approve using `qa-shop` for reviewers (or name another isolated test business).
2. Create the reviewer mailbox and Google account. Sedra cannot create accounts for you.
3. Approve making that identity an owner of `qa-shop`.
