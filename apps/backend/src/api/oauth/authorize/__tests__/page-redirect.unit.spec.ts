import { renderAuthorizePage } from "../page"

const page = (redirectUri: string) =>
  renderAuthorizePage({
    clientName: "Some assistant",
    redirectUri,
    kind: "partner",
    params: {
      client_id: "mcpc_test",
      redirect_uri: redirectUri,
      code_challenge: "x",
      code_challenge_method: "S256",
      state: "s",
      resource: "https://api.example.test/mcp/partner",
    },
  })

describe("the sign-in page says where the answer goes", () => {
  it("warns when the app runs on a computer, whose name nobody can check", () => {
    const html = page("http://localhost:3118/callback")
    expect(html).toContain("http://localhost:3118/callback")
    expect(html).toContain("Continue only if you just started it yourself")
  })

  it("does not warn for a website", () => {
    const html = page("https://assistant.example.test/callback")
    expect(html).toContain("https://assistant.example.test/callback")
    expect(html).not.toContain("Continue only if you just started it yourself")
  })
})
