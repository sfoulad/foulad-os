-- Google account linking: migration and lockout review. READ-ONLY, aggregates only (no emails, ids or names).
-- Run in a read-only transaction:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f google-linking-review.sql
BEGIN TRANSACTION READ ONLY;

-- A. Merchant / platform accounts (foulad_app_identity -> "user").
WITH g AS (
  SELECT i.user_id, i.created_at AS linked_at, u.created_at AS user_created_at,
         lower(split_part(u.email, '@', 2)) AS user_domain,
         lower(split_part(coalesce(i.email, ''), '@', 2)) AS identity_domain
    FROM foulad_app_identity i
    JOIN "user" u ON u.id = i.user_id AND u.deleted_at IS NULL
   WHERE i.provider = 'google' AND i.deleted_at IS NULL
), c AS (
  SELECT g.*,
         g.user_domain NOT IN ('gmail.com', 'googlemail.com') AS user_email_not_gmail,
         -- Linked by email (inferred): the Google identity was added well after the user existed, and no other
         -- path adds one automatically (the session link route also does this; see audit_session_links below).
         g.linked_at > g.user_created_at + interval '60 seconds' AS added_later
    FROM g
)
SELECT
  count(*)                                                       AS a1_google_identities,
  count(*) FILTER (WHERE user_email_not_gmail)                   AS a2_user_email_not_gmail,
  count(*) FILTER (WHERE user_email_not_gmail AND user_domain LIKE '%.sedra.invalid') AS a3_placeholder_user_email,
  count(*) FILTER (WHERE user_email_not_gmail AND added_later)   AS a4_not_gmail_added_after_user,
  count(DISTINCT c.user_id) FILTER (WHERE user_email_not_gmail AND added_later) AS a5_users_affected,
  count(DISTINCT c.user_id) FILTER (WHERE user_email_not_gmail AND added_later AND EXISTS (
    SELECT 1 FROM foulad_tenant_member m WHERE m.actor_type = 'user' AND m.actor_id = c.user_id AND m.deleted_at IS NULL)) AS a6_of_which_merchant_members,
  count(DISTINCT c.user_id) FILTER (WHERE user_email_not_gmail AND added_later AND EXISTS (
    SELECT 1 FROM foulad_tenant_member m WHERE m.actor_type = 'user' AND m.actor_id = c.user_id AND m.role = 'owner' AND m.deleted_at IS NULL)) AS a7_of_which_owners,
  count(DISTINCT c.user_id) FILTER (WHERE user_email_not_gmail AND added_later AND EXISTS (
    SELECT 1 FROM foulad_platform_admin p WHERE p.user_id = c.user_id AND p.deleted_at IS NULL)) AS a8_of_which_platform_admins,
  count(*) FILTER (WHERE user_email_not_gmail AND added_later AND identity_domain <> user_domain) AS a9_identity_email_now_differs
FROM c;

-- B. Of A4, how many were linked from a signed-in session (audited me.identities.link) rather than by email.
SELECT count(*) AS b1_audited_session_links_google
  FROM foulad_audit_log a
 WHERE a.capability = 'me.identities.link' AND a.input_redacted->>'provider' = 'google';

-- C. Shopper accounts (Medusa auth: provider_identity 'sedra_google' -> auth_identity.app_metadata.customer_id -> customer).
WITH g AS (
  SELECT ai.app_metadata->>'customer_id' AS customer_id, pi.created_at AS linked_at, cu.created_at AS customer_created_at,
         lower(split_part(cu.email, '@', 2)) AS customer_domain
    FROM provider_identity pi
    JOIN auth_identity ai ON ai.id = pi.auth_identity_id AND ai.deleted_at IS NULL
    JOIN customer cu ON cu.id = ai.app_metadata->>'customer_id' AND cu.deleted_at IS NULL
   WHERE pi.provider = 'sedra_google' AND pi.deleted_at IS NULL
)
SELECT
  count(*) AS c1_customer_google_identities,
  count(*) FILTER (WHERE customer_domain NOT IN ('gmail.com', 'googlemail.com')) AS c2_customer_email_not_gmail,
  count(*) FILTER (WHERE customer_domain NOT IN ('gmail.com', 'googlemail.com') AND linked_at > customer_created_at + interval '60 seconds') AS c3_not_gmail_added_after_customer
FROM g;

ROLLBACK;
