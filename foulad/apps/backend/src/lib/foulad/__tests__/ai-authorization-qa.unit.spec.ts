import { describeClient } from "../ai-authorization"

/**
 * QA security review (defect demonstrations, expected to FAIL until fixed).
 * verified_platform is stored on the connection and shown in the Sedra app as the assistant's platform, so it must
 * only be set for the platform's own hosts (exact host or a real subdomain), never for look-alike registrable domains.
 * Any DCR client can register such a redirect URI on mcp.sedra.one.
 */
describe("QA: describeClient verified platform", () => {
  it.each([
    "https://evilclaude.ai/cb",
    "https://notanthropic.com/cb",
    "https://fakechatgpt.com/cb",
    "https://phishing-openai.com/cb",
  ])("does not mark %s as a verified platform", (redirect_uri) => {
    expect(describeClient({ name: "Claude", redirect_uri }).verified_platform).toBeNull()
  })
  it("does not mark a loopback or private-scheme redirect as a verified platform", () => {
    expect(describeClient({ name: "Claude", redirect_uri: "http://127.0.0.1:6274/cb" }).verified_platform).toBeNull()
  })
})
