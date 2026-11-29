import crypto from "node:crypto"
import { APPROVED_ID_HASHES, matchesApproved } from "../../../migration-scripts/address-cache-cleanup-approved"

const h = (id: string) => crypto.createHash("sha256").update(id).digest("hex").slice(0, 12)

describe("owner-approved building-cache cleanup guard", () => {
  const ids = ["geob_a", "geob_b", "geob_c"]
  const approved = ids.map(h)
  it("applies only when the candidates are exactly the approved set", () => {
    expect(matchesApproved(ids, approved)).toBe(true)
    expect(matchesApproved([...ids].reverse(), approved)).toBe(true)
  })
  it("refuses extra, missing or different candidates", () => {
    expect(matchesApproved([...ids, "geob_d"], approved)).toBe(false)
    expect(matchesApproved(ids.slice(0, 2), approved)).toBe(false)
    expect(matchesApproved(["geob_a", "geob_b", "geob_x"], approved)).toBe(false)
    expect(matchesApproved([], approved)).toBe(false)
  })
  it("pins the six hashes from the production dry run", () => {
    expect(APPROVED_ID_HASHES).toHaveLength(6)
    expect(new Set(APPROVED_ID_HASHES).size).toBe(6)
  })
})
