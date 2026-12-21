/**
 * #2937 — the partner half of the OAuth front door, the pure parts.
 *
 * The flow itself is proven over HTTP in
 * `integration-tests/http/partner-mcp-oauth.spec.ts`. These pin the small
 * decisions that flow rests on: which resource a request is for, what a
 * partner token carries, and which routes a connected app may never call.
 */
import jwt from "jsonwebtoken"

import {
  MCP_OAUTH_ACCESS_TTL_SEC,
  asResourceKind,
  authorizationServerMetadata,
  mintPartnerAccessToken,
  partnerBearerChallenge,
  partnerProtectedResourceMetadata,
  protectedResourceMetadata,
  resolveRequestedResourceKind,
  resourceKindFromIndicator,
} from "../mcp-oauth"
import {
  partnerOauthMayNotUse,
  secondFactorStillOwed,
  verifyPartnerOauthClaims,
} from "../mcp-oauth-partner"

const ISSUER = "https://api.example.com"

describe("which resource a request is for", () => {
  it("reads the resource indicator by its path, whatever the host", () => {
    expect(resourceKindFromIndicator(`${ISSUER}/mcp/partner`)).toBe("partner")
    expect(resourceKindFromIndicator("https://other.example/mcp/partner/")).toBe("partner")
    expect(resourceKindFromIndicator(`${ISSUER}/mcp/admin`)).toBe("admin")
    expect(resourceKindFromIndicator("/mcp/partner")).toBe("partner")
  })

  it("names neither for anything else", () => {
    for (const v of [undefined, null, "", "   ", 7, `${ISSUER}/mcp/partnerx`, `${ISSUER}/partners/mcp`, ISSUER]) {
      expect(resourceKindFromIndicator(v)).toBeNull()
    }
  })

  it("lets the indicator win, then the partner scope, and defaults to admin", () => {
    expect(resolveRequestedResourceKind(`${ISSUER}/mcp/partner`, "mcp:read")).toBe("partner")
    expect(resolveRequestedResourceKind(`${ISSUER}/mcp/admin`, "mcp:partner")).toBe("admin")
    expect(resolveRequestedResourceKind(undefined, "mcp:partner")).toBe("partner")
    expect(resolveRequestedResourceKind(undefined, "openid mcp:partner")).toBe("partner")
    // What every existing admin client sends: nothing changes for them.
    expect(resolveRequestedResourceKind(undefined, undefined)).toBe("admin")
    expect(resolveRequestedResourceKind(undefined, "mcp:read mcp:write")).toBe("admin")
  })

  it("treats any stored value but 'partner' as admin (rows from before the column)", () => {
    expect(asResourceKind("partner")).toBe("partner")
    for (const v of ["admin", null, undefined, "", "PARTNER"]) expect(asResourceKind(v)).toBe("admin")
  })
})

describe("the partner access token", () => {
  const SECRET = "unit-test-secret"
  const mint = (over: Record<string, unknown> = {}) =>
    mintPartnerAccessToken({
      secret: SECRET,
      partnerId: "partner_1",
      authIdentityId: "authid_1",
      tokenId: "mcpt_1",
      ...over,
    } as any)

  it("is signed as the partner, carries the claim, and expires on its own clock", () => {
    const claims = jwt.verify(mint(), SECRET) as any
    expect(claims).toMatchObject({
      actor_type: "partner",
      actor_id: "partner_1",
      auth_identity_id: "authid_1",
      app_metadata: { partner_id: "partner_1" },
      mcp_oauth: { token_id: "mcpt_1", resource: "partner" },
    })
    expect(claims.exp - claims.iat).toBe(MCP_OAUTH_ACCESS_TTL_SEC)
  })

  it("leaves out what the core sign-in refresh needs, so it cannot be renewed there", () => {
    const claims = jwt.decode(mint()) as any
    expect(claims.auth_provider).toBeUndefined()
    expect(claims.mfa_enabled).toBeUndefined()
  })

  it("can be minted already expired, and then does not verify", () => {
    expect(() => jwt.verify(mint({ expiresInSec: -60 }), SECRET)).toThrow(/expired/)
  })
})

describe("discovery for /mcp/partner", () => {
  it("describes the partner resource and its one scope", () => {
    expect(partnerProtectedResourceMetadata(ISSUER)).toMatchObject({
      resource: `${ISSUER}/mcp/partner`,
      authorization_servers: [ISSUER],
      scopes_supported: ["mcp:partner"],
    })
  })

  it("leaves the admin resource's document alone", () => {
    const admin = protectedResourceMetadata(ISSUER) as any
    expect(admin.resource).toBe(`${ISSUER}/mcp/admin`)
    expect(admin.scopes_supported).not.toContain("mcp:partner")
  })

  it("advertises the partner scope on the one authorization server", () => {
    expect((authorizationServerMetadata(ISSUER) as any).scopes_supported).toContain("mcp:partner")
  })

  it("points the 401 challenge at the partner document, not the admin one", () => {
    const header = partnerBearerChallenge(ISSUER, { code: "invalid_token", description: 'say "no"' })
    expect(header).toContain(`resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp/partner"`)
    expect(header).toContain(`scope="mcp:partner"`)
    expect(header).toContain(`error="invalid_token"`)
    // A quote in the description must not end the header value early.
    expect(header).not.toContain('say "no"')
  })
})

describe("routes a connected app may never call", () => {
  it("refuses every route that would hand it a longer-lived credential", () => {
    for (const [method, path] of [
      ["POST", "/partners"],
      ["GET", "/partners/api-keys"],
      ["POST", "/partners/api-keys"],
      ["DELETE", "/partners/api-keys/key_1"],
      ["POST", "/partners/me/pin"],
      ["GET", "/partners/me/two-step"],
      ["POST", "/partners/me/two-step/confirm"],
      ["POST", "/partners/auth/refresh"],
      ["GET", "/partners/connected-apps"],
      ["DELETE", "/partners/connected-apps/mcpt_1"],
      ["POST", "/partners/admins"],
      ["DELETE", "/partners/admins/adm_1"],
      ["POST", "/partners/api-keys/?x=1"],
    ]) {
      expect({ method, path, refused: partnerOauthMayNotUse(method, path) }).toEqual({ method, path, refused: true })
    }
  })

  it("lets the ordinary work through", () => {
    for (const [method, path] of [
      ["GET", "/partners"],
      ["GET", "/partners/details"],
      ["GET", "/partners/admins"],
      ["GET", "/partners/designs/d_1"],
      ["PUT", "/partners/designs/d_1"],
      ["POST", "/partners/production-runs/run_1/stage/handover"],
      ["GET", "/partners/api-keys-not-this"],
    ]) {
      expect({ method, path, refused: partnerOauthMayNotUse(method, path) }).toEqual({ method, path, refused: false })
    }
  })
})

describe("is this token still a live partner authorization", () => {
  const containerWith = (getToken: (id: string) => any) => ({
    resolve: () => ({ getToken: async (id: string) => getToken(id) }),
  })
  const row = (over: Record<string, unknown> = {}) => ({
    id: "mcpt_1",
    resource: "partner",
    partner_id: "partner_1",
    revoked_at: null,
    ...over,
  })
  const claims = (over: Record<string, unknown> = {}) => ({
    actor_type: "partner",
    actor_id: "partner_1",
    mcp_oauth: { token_id: "mcpt_1" },
    ...over,
  })
  const verdict = (r: any, c: any = claims()) => verifyPartnerOauthClaims(containerWith(() => r), c)

  it("accepts the row's own partner", async () => {
    expect(await verdict(row())).toEqual({ ok: true, tokenId: "mcpt_1" })
  })

  it("refuses a missing, disconnected, admin or other-partner authorization", async () => {
    for (const r of [
      null,
      row({ revoked_at: new Date() }),
      row({ resource: "admin" }),
      row({ partner_id: null }),
      row({ partner_id: "partner_2" }),
    ]) {
      expect(await verdict(r)).toMatchObject({ ok: false, status: 401 })
    }
    expect(await verdict(row(), claims({ actor_type: "user" }))).toMatchObject({ ok: false, status: 401 })
  })

  it("refuses a token with no OAuth claim at all", async () => {
    expect(await verdict(row(), claims({ mcp_oauth: undefined }))).toMatchObject({ ok: false, status: 401 })
  })

  it("fails closed when the row cannot be read", async () => {
    const broken = {
      resolve: () => ({
        getToken: async () => {
          throw new Error("db down")
        },
      }),
    }
    expect(await verifyPartnerOauthClaims(broken, claims())).toMatchObject({ ok: false, status: 503 })
  })
})

describe("is a second sign-in step still owed", () => {
  const containerWith = (listAuthMfa: () => any) => ({ resolve: () => ({ listAuthMfa }) })

  it("is not owed when the account has no factor turned on", async () => {
    expect(await secondFactorStillOwed(containerWith(async () => []), { auth_identity_id: "a" } as any)).toBe(false)
  })

  it("is owed when a factor is on and this sign-in has not finished it", async () => {
    expect(await secondFactorStillOwed(containerWith(async () => [{ id: "f" }]), { auth_identity_id: "a" } as any)).toBe(true)
  })

  it("is not owed once the challenge is completed", async () => {
    const auth = { auth_identity_id: "a", mfa_challenge_completed_at: 1766300000 } as any
    expect(await secondFactorStillOwed(containerWith(async () => [{ id: "f" }]), auth)).toBe(false)
  })

  it("fails closed when the factors cannot be read", async () => {
    const broken = containerWith(async () => {
      throw new Error("db down")
    })
    expect(await secondFactorStillOwed(broken, { auth_identity_id: "a" } as any)).toBe(true)
  })
})
