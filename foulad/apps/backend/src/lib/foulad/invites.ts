import crypto from "crypto"

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no 0/O/1/I

/** Human-friendly invite code, e.g. SDR-7KQ2-M9XH (legacy FOS- codes stay valid). Only its hash is stored. */
export function generateInviteCode() {
  const pick = () => Array.from(crypto.randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join("")
  const code = `SDR-${pick()}-${pick()}`
  return { code, hash: hashInviteCode(code) }
}

export function hashInviteCode(code: string) {
  return crypto.createHash("sha256").update(code.trim().toUpperCase()).digest("hex")
}
