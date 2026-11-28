# ADR 0010: Native Apple/Google sign-in exchanged for Foulad app sessions
Status: accepted

**Decision.** The iOS app uses native Sign in with Apple and Google. The backend
verifies the provider ID token (JWKS signature, issuer, audience = our bundle or client
ID, expiry, Apple nonce) and issues its own session: an HS256 access token (30 min,
bound to a server-side session) and an opaque refresh token (hash stored, rotated on
every use, reuse revokes the session). Roles come only from server state: super-admin
emails from configuration, memberships, vendor seats. Accounts link by
**provider-verified** email only. Invite codes cover Apple private-relay addresses.
Team management is `humanOnly`, so AI credentials cannot invite or remove people.

**Consequences.** No passwords stored, instant revocation, and the same capability
pipeline for app, MCP and REST. A development sign-in exists for simulators and CI and
is disabled unless its secret is configured.
