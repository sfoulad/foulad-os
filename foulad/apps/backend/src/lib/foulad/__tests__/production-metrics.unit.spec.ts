import fs from "fs"
import path from "path"
import {
  QA_CTES, errorCode, includeTestParam, isFlaggedTestBusiness, problemBucket, qaApplicationSql, qaApprovalSql, qaAuditSql, testTenantFlagSql,
} from "../production-metrics"

describe("production metrics: problem buckets", () => {
  it("5xx and unexpected failures are server errors", () => {
    expect(problemBucket("failed", "internal: Operation failed")).toBe("server_errors")
    expect(problemBucket("failed", "unavailable: Provider down")).toBe("server_errors")
    expect(problemBucket("failed", null)).toBe("server_errors")
    expect(problemBucket("failed", "something odd")).toBe("server_errors")
  })
  it("404/409 on valid calls are application failures", () => {
    expect(problemBucket("failed", "not_found: Order not found")).toBe("application_failures")
    expect(problemBucket("failed", "conflict: Already fulfilled")).toBe("application_failures")
    expect(problemBucket("denied", "idempotency_conflict: reused key")).toBe("application_failures")
  })
  it("400s are client validation errors, including an unknown capability", () => {
    expect(problemBucket("denied", "invalid_input: Input failed validation")).toBe("client_validation")
    expect(problemBucket("failed", "invalid_input: bad date")).toBe("client_validation")
    expect(problemBucket("denied", "tenant_required: needs a business")).toBe("client_validation")
    expect(problemBucket("denied", "idempotency_key_required: missing")).toBe("client_validation")
    expect(problemBucket("denied", "not_found: Unknown capability \"x\"")).toBe("client_validation")
  })
  it("401/403/429 are security refusals", () => {
    for (const code of ["unauthenticated", "forbidden", "tenant_forbidden", "not_a_member", "rate_limited"]) {
      expect(problemBucket("denied", `${code}: no`)).toBe("security_refusals")
      expect(problemBucket("failed", `${code}: no`)).toBe("security_refusals")
    }
  })
  it("a human approval rejection is a decision, not a fault", () => {
    expect(problemBucket("denied", null)).toBe("approval_rejections")
  })
  it("reads the stable code only", () => {
    expect(errorCode("not_found: Order not found: ord_1")).toBe("not_found")
    expect(errorCode(null)).toBe("")
  })
})

describe("production metrics: authoritative flags only", () => {
  it("a qa- handle without the flag is not a test business; a flagged business is", () => {
    expect(isFlaggedTestBusiness({ handle: "qa-shop", settings: {} } as any)).toBe(false)
    expect(isFlaggedTestBusiness({ handle: "corner-bakery", settings: { test_business: true } } as any)).toBe(true)
    expect(isFlaggedTestBusiness({ settings: JSON.stringify({ test_business: true }) })).toBe(true)
    expect(isFlaggedTestBusiness({ settings: { test_business: "true" } })).toBe(false)
    expect(isFlaggedTestBusiness(null)).toBe(false)
  })
  it("classification SQL never uses handles, emails or names", () => {
    const sql = [QA_CTES, testTenantFlagSql("t"), qaAuditSql("a"), qaApprovalSql("r"), qaApplicationSql("v")].join("\n")
    expect(sql).not.toMatch(/handle/i)
    expect(sql).not.toMatch(/email/i)
    expect(sql).not.toMatch(/name/i)
    expect(sql).not.toMatch(/qa-%/)
    expect(sql).toMatch(/settings->>'test_business'/)
    expect(sql).toMatch(/metadata->>'sedra_qa_identity'/)
    expect(sql).toMatch(/test_identity = true/)
    expect(sql).toMatch(/like '%\.qa'/)
  })
  it("the overview and waiting list do not classify by naming", () => {
    for (const f of ["../../../api/foulad/app/admin/applications/route.ts", "../production-metrics.ts"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8")
      expect(src).not.toMatch(/isTestEmail|testEmailSql|\^qa-|handle like/)
    }
    const ov = fs.readFileSync(path.join(__dirname, "../../../api/foulad/app/admin/overview/route.ts"), "utf8")
    expect(ov).not.toMatch(/endsWith\("\.qa"\)|isTestEmail|testEmailSql/)
  })
  it("include_test accepts 1 and true only", () => {
    expect(includeTestParam("1")).toBe(true)
    expect(includeTestParam("true")).toBe(true)
    expect(includeTestParam(true)).toBe(true)
    expect(includeTestParam("0")).toBe(false)
    expect(includeTestParam(undefined)).toBe(false)
  })
})
