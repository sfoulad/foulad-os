/**
 * Exact shapes of what this gateway stores, checked before any Durable Object or KV lookup, so a made-up bearer token
 * costs nothing (no storage request) and cannot reach a connection's object.
 *  - A Sedra connection id (the OAuth grant's userId): Core's API client id, "apic_" + a ULID.
 *  - An OAuth token from the library: <connection id>:<grant id, 16 chars>:<secret, 32 chars> (isIssuedTokenFormat).
 *  - The library's records: grant:<connection id>:<grant id>, token:<connection id>:<grant id>:<sha-256 hex>.
 */
export const CONNECTION_ID = /^apic_[0-9A-HJKMNP-TV-Z]{26}$/
const ID = "apic_[0-9A-HJKMNP-TV-Z]{26}"
export const OAUTH_TOKEN = new RegExp(`^(${ID}):[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{32}$`)
export const GRANT_KEY = new RegExp(`^grant:(${ID}):[A-Za-z0-9_-]{16}$`)
export const TOKEN_KEY = new RegExp(`^token:(${ID}):[A-Za-z0-9_-]{16}:[0-9a-f]{64}$`)
export const TOKEN_LIST_PREFIX = new RegExp(`^token:(${ID}):[A-Za-z0-9_-]{16}:$`)
