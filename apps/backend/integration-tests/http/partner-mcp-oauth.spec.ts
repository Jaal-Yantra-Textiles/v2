/**
 * #2937 — Partner MCP over OAuth, the way ChatGPT and Claude connect.
 *
 * Everything here goes over HTTP, through the real routes. Each `it` is one of
 * the issue's "must prove" lines:
 *
 *  - the 401 challenge and the discovery documents a connector follows;
 *  - dynamic registration + PKCE (S256 only) end to end, then real tool calls;
 *  - partner A's token cannot be issued for, read or change partner B;
 *  - a partner token is refused on /admin/* and /mcp/admin, an admin token on
 *    /mcp/partner and /partners/*;
 *  - an authorization code is bound to its resource and cannot cross over;
 *  - a disconnected token stops at once; an expired one gets the challenge;
 *  - two-step sign-in must be finished before any code is issued;
 *  - the five stage tools reach their routes, and stop at the confirm rail.
 *
 * Every guard these tests lean on was broken once by hand and the matching
 * test watched going red (see the PR). A guard nobody has seen fail is a hope.
 *
 * The runner restores the database before every test, so each `it` starts from
 * the `beforeAll` world and makes its own connections.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-mcp-oauth
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { mintPartnerAccessToken } from "../../src/lib/mcp-oauth"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { MCP_OAUTH_MODULE } from "../../src/modules/mcp_oauth"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

/** Never throw on a status: the statuses ARE the assertions here. */
const ANY = { validateStatus: () => true }

const REDIRECT = "https://connector.example/oauth/callback"
const PARTNER_RESOURCE = "https://api.example/mcp/partner"
const ADMIN_RESOURCE = "https://api.example/mcp/admin"
const PASSWORD = "supersecret"

const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
}
const FORM = { "Content-Type": "application/x-www-form-urlencoded" }

const rpc = (method: string, params: Record<string, unknown>, id = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
})
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const form = (o: Record<string, string>) => new URLSearchParams(o).toString()

const pkce = () => {
  const verifier = crypto.randomBytes(48).toString("base64url")
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
  return { verifier, challenge }
}

/** RFC 6238, so the test can be the authenticator app. */
const totp = (secretBase32: string, at = Date.now()): string => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const ch of secretBase32.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0")
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const h = crypto.createHmac("sha1", key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6
  return String(n).padStart(6, "0")
}

type Partner = { id: string; email: string; token: string; name: string }
type Connection = {
  clientId: string
  access: string
  refresh: string
  tokenId: string
  code: string
  verifier: string
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  // ── world ───────────────────────────────────────────────────────────────
  const newPartner = async (tag: string): Promise<Partner> => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `oauth-${unique}@jyt.test`
    const name = `Partner ${unique}`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const res = await api.post(
      "/partners",
      { name, handle: `partner-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: bearer(l1.data.token) }
    )
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    return { id, email, token: l2.data.token, name }
  }

  const registerClient = async (name = "ChatGPT") => {
    const res = await api.post(
      "/oauth/register",
      {
        client_name: name,
        redirect_uris: [REDIRECT],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      ANY
    )
    expect(res.status).toBe(201)
    // A public client: no secret is ever issued.
    expect(res.data.client_secret).toBeUndefined()
    return res.data.client_id as string
  }

  const consentBody = (clientId: string, challenge: string, extra: Record<string, unknown> = {}) => ({
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st-1",
    ...extra,
  })

  const partnerConsent = (token: string, clientId: string, challenge: string, extra: Record<string, unknown> = {}) =>
    api.post(
      "/oauth/authorize/partner-consent",
      consentBody(clientId, challenge, { resource: PARTNER_RESOURCE, ...extra }),
      { headers: bearer(token), ...ANY }
    )

  const exchange = (o: Record<string, string>) =>
    api.post("/oauth/token", form(o), { headers: FORM, ...ANY })

  const codeOf = (redirectTo: string) => new URL(redirectTo).searchParams.get("code") as string

  /** The whole connector flow for a partner, exactly as a public client runs it. */
  const connect = async (partner: Partner, clientName = "ChatGPT"): Promise<Connection> => {
    const clientId = await registerClient(clientName)
    const { verifier, challenge } = pkce()
    const consent = await partnerConsent(partner.token, clientId, challenge)
    expect(consent.status).toBe(200)
    const code = codeOf(consent.data.redirect_to)
    const tok = await exchange({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: PARTNER_RESOURCE,
    })
    expect(tok.status).toBe(200)
    const claims = jwt.decode(tok.data.access_token) as any
    return {
      clientId,
      access: tok.data.access_token,
      refresh: tok.data.refresh_token,
      tokenId: claims.mcp_oauth.token_id,
      code,
      verifier,
    }
  }

  /** The admin flow, to have a real ADMIN OAuth token to try on the wrong door. */
  const connectAdmin = async () => {
    const clientId = await registerClient("Admin client")
    const { verifier, challenge } = pkce()
    const admin = await getAuthHeaders(api)
    const consent = await api.post(
      "/oauth/authorize/consent",
      consentBody(clientId, challenge, { level: "read", resource: ADMIN_RESOURCE }),
      { ...admin, ...ANY }
    )
    expect(consent.status).toBe(200)
    const code = codeOf(consent.data.redirect_to)
    return { clientId, verifier, challenge, code, adminHeaders: admin }
  }

  const mcp = (path: string, token: string | null, body: any) =>
    api.post(path, body, {
      headers: { ...MCP_HEADERS, ...(token ? bearer(token) : {}) },
      ...ANY,
    })

  /** A tool call on /mcp/partner; returns the tool envelope. */
  const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
    const res = await mcp("/mcp/partner", token, rpc("tools/call", { name, arguments: args }))
    expect(res.status).toBe(200)
    const text = res.data?.result?.content?.[0]?.text
    if (typeof text !== "string") {
      throw new Error(`[${name}] no tool payload — ${JSON.stringify(res.data).slice(0, 600)}`)
    }
    return JSON.parse(text)
  }

  const jwtSecret = () =>
    (getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE) as any).projectConfig.http
      .jwtSecret as string

  const tokenRow = async (id: string) =>
    (await (getContainer().resolve(MCP_OAUTH_MODULE) as any).listMcpOauthTokens({ id }))[0]

  const expectChallenge = (res: any) => {
    expect(res.status).toBe(401)
    const header = String(res.headers["www-authenticate"] || "")
    expect(header).toMatch(/^Bearer /)
    expect(header).toContain('resource_metadata="')
    expect(header).toContain("/.well-known/oauth-protected-resource/mcp/partner")
    return header
  }

  let A: Partner
  let B: Partner
  let designB: string

  beforeAll(async () => {
    await createAdminUser(getContainer())
    A = await newPartner("a")
    B = await newPartner("b")
    designB = (
      await api.post(
        "/partners/designs",
        { name: "B's private design", description: "only B", design_type: "Original", priority: "High" },
        { headers: bearer(B.token) }
      )
    ).data.design.id
  })

  // ── 1. discovery ────────────────────────────────────────────────────────
  it("answers 401 with the challenge, and the discovery chain leads to the partner sign-in", async () => {
    // No token: POST and the GET probe both get the challenge.
    const header = expectChallenge(await mcp("/mcp/partner", null, rpc("tools/list", {})))
    expect(header).toContain('scope="mcp:partner"')
    expectChallenge(await api.get("/mcp/partner", ANY))

    // The document the header points at describes THIS resource.
    const prm = await api.get("/.well-known/oauth-protected-resource/mcp/partner", ANY)
    expect(prm.status).toBe(200)
    expect(prm.data.resource).toMatch(/\/mcp\/partner$/)
    expect(prm.data.scopes_supported).toEqual(["mcp:partner"])
    expect(prm.data.authorization_servers).toHaveLength(1)

    // The admin resource's documents are unchanged.
    const bare = await api.get("/.well-known/oauth-protected-resource", ANY)
    expect(bare.data.resource).toMatch(/\/mcp\/admin$/)
    const suffixed = await api.get("/.well-known/oauth-protected-resource/mcp/admin", ANY)
    expect(suffixed.data.resource).toMatch(/\/mcp\/admin$/)
    expect(suffixed.data.scopes_supported).not.toContain("mcp:partner")

    const as = await api.get("/.well-known/oauth-authorization-server", ANY)
    expect(as.data.code_challenge_methods_supported).toEqual(["S256"])
    expect(as.data.registration_endpoint).toMatch(/\/oauth\/register$/)
    expect(as.data.scopes_supported).toContain("mcp:partner")
  })

  // ── 2. DCR + PKCE end to end ────────────────────────────────────────────
  it("runs dynamic registration + PKCE (S256 only) end to end, then real tool calls", async () => {
    const clientId = await registerClient("ChatGPT")
    const { verifier, challenge } = pkce()

    const authorizeUrl = (extra: Record<string, string>) =>
      `/oauth/authorize?${form({
        response_type: "code",
        client_id: clientId,
        redirect_uri: REDIRECT,
        state: "st-1",
        resource: PARTNER_RESOURCE,
        ...extra,
      })}`

    // The page a partner lands on is the PARTNER sign-in, not the admin one.
    const page = await api.get(authorizeUrl({ code_challenge: challenge, code_challenge_method: "S256" }), ANY)
    expect(page.status).toBe(200)
    expect(page.headers["x-frame-options"]).toBe("DENY")
    expect(page.data).toContain("/auth/partner/emailpass")
    expect(page.data).toContain("/oauth/authorize/partner-consent")
    expect(page.data).not.toContain("/auth/user/emailpass")
    // It carries the second-step form, for accounts with two-step sign-in.
    expect(page.data).toContain("/auth/mfa/challenges/")
    // A client that names no resource is recognised by the partner scope.
    const byScope = await api.get(
      `/oauth/authorize?${form({
        response_type: "code",
        client_id: clientId,
        redirect_uri: REDIRECT,
        scope: "mcp:partner",
        code_challenge: challenge,
        code_challenge_method: "S256",
      })}`,
      ANY
    )
    expect(byScope.data).toContain("/auth/partner/emailpass")
    // And with neither, it is the admin page, as it always was.
    const adminPage = await api.get(
      `/oauth/authorize?${form({
        response_type: "code",
        client_id: clientId,
        redirect_uri: REDIRECT,
        code_challenge: challenge,
        code_challenge_method: "S256",
      })}`,
      ANY
    )
    expect(adminPage.data).toContain("/auth/user/emailpass")
    expect(adminPage.data).not.toContain("/auth/partner/emailpass")

    // 🔴 A `state` built to break out of the inline script must arrive inert.
    const hostile = await api.get(
      authorizeUrl({
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "</script><script>window.__pwned=1</script>",
      }),
      ANY
    )
    expect(hostile.status).toBe(200)
    expect(hostile.data).not.toContain("<script>window.__pwned")

    // PKCE is required, and `plain` is refused, at the page…
    const noRedirect = { ...ANY, maxRedirects: 0 }
    const plain = await api.get(authorizeUrl({ code_challenge: verifier, code_challenge_method: "plain" }), noRedirect)
    expect(plain.status).toBe(302)
    expect(new URL(plain.headers.location).searchParams.get("error")).toBe("invalid_request")
    const none = await api.get(authorizeUrl({}), noRedirect)
    expect(none.status).toBe(302)
    expect(new URL(none.headers.location).searchParams.get("error")).toBe("invalid_request")
    // …and at the consent endpoint, which a client can call without the page.
    const plainConsent = await partnerConsent(A.token, clientId, verifier, { code_challenge_method: "plain" })
    expect(plainConsent.status).toBe(400)
    // An unregistered redirect URI gets no code.
    const badRedirect = await partnerConsent(A.token, clientId, challenge, {
      redirect_uri: "https://evil.example/cb",
    })
    expect(badRedirect.status).toBe(400)

    // Who the page will name before "Allow".
    const who = await api.get("/oauth/authorize/partner", { headers: bearer(A.token), ...ANY })
    expect(who.status).toBe(200)
    expect(who.data.partners).toEqual([expect.objectContaining({ id: A.id, name: A.name, admin_email: A.email })])

    const consent = await partnerConsent(A.token, clientId, challenge)
    expect(consent.status).toBe(200)
    expect(consent.data.partner).toMatchObject({ id: A.id })
    const back = new URL(consent.data.redirect_to)
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT)
    expect(back.searchParams.get("state")).toBe("st-1")
    const code = back.searchParams.get("code") as string

    const base = { grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT }
    // The wrong verifier proves nothing.
    const wrong = await exchange({ ...base, code_verifier: pkce().verifier })
    expect(wrong.status).toBe(400)
    expect(wrong.data.error).toBe("invalid_grant")
    // The challenge itself is not the verifier (that would be `plain`).
    const asPlain = await exchange({ ...base, code_verifier: challenge })
    expect(asPlain.status).toBe(400)

    const tok = await exchange({ ...base, code_verifier: verifier, resource: PARTNER_RESOURCE })
    expect(tok.status).toBe(200)
    expect(tok.data).toMatchObject({ token_type: "Bearer", scope: "mcp:partner", expires_in: 3600 })
    expect(typeof tok.data.refresh_token).toBe("string")

    // Signed as the partner, with the claim, and its OWN one-hour expiry.
    const claims = jwt.verify(tok.data.access_token, jwtSecret()) as any
    expect(claims).toMatchObject({
      actor_type: "partner",
      actor_id: A.id,
      mcp_oauth: { token_id: expect.stringMatching(/^mcpt_/), resource: "partner" },
    })
    expect(claims.exp - claims.iat).toBe(3600)
    expect(claims.auth_provider).toBeUndefined()
    const row = await tokenRow(claims.mcp_oauth.token_id)
    expect(row).toMatchObject({ resource: "partner", partner_id: A.id, level: "partner", revoked_at: null })

    // The same tools as /partners/mcp, the five stage tools among them.
    const list = await mcp("/mcp/partner", tok.data.access_token, rpc("tools/list", {}))
    expect(list.status).toBe(200)
    const names: string[] = (list.data?.result?.tools ?? []).map((t: any) => t.name)
    const inApp = await mcp("/partners/mcp", A.token, rpc("tools/list", {}))
    expect(names).toEqual((inApp.data?.result?.tools ?? []).map((t: any) => t.name))
    for (const stageTool of [
      "get_run_stage",
      "send_pieces_to_next_stage",
      "confirm_pieces_received",
      "confirm_material_received",
      "send_material_to_maker",
    ]) {
      expect(names).toContain(stageTool)
    }

    // A real call: the token IS partner A.
    const details = await tool(tok.data.access_token, "get_partner_details")
    expect(details.ok).toBe(true)
    expect(JSON.stringify(details.data)).toContain(A.id)
    expect(JSON.stringify(details.data)).not.toContain(B.id)

    // Refresh: a new access token, the same authorization, the old refresh dead.
    const refreshed = await exchange({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: tok.data.refresh_token,
    })
    expect(refreshed.status).toBe(200)
    expect((jwt.decode(refreshed.data.access_token) as any).mcp_oauth.token_id).toBe(claims.mcp_oauth.token_id)
    expect(refreshed.data.refresh_token).not.toBe(tok.data.refresh_token)
    expect((await tool(refreshed.data.access_token, "get_partner_details")).ok).toBe(true)
    const stale = await exchange({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: tok.data.refresh_token,
    })
    expect(stale.status).toBe(400)

    // A code is good once. Using it again kills what it issued.
    const replay = await exchange({ ...base, code_verifier: verifier })
    expect(replay.status).toBe(400)
    expectChallenge(await mcp("/mcp/partner", refreshed.data.access_token, rpc("tools/list", {})))
  })

  // ── 3. one partner, and only that one ───────────────────────────────────
  it("binds the token to the signed-in partner: A cannot be issued, read or change B", async () => {
    const clientId = await registerClient()
    const { challenge } = pkce()

    // 🔴 A asks for a token on B's partner. Refused, and no code is written.
    const grants: any = getContainer().resolve(MCP_OAUTH_MODULE)
    const before = (await grants.listMcpOauthGrants({ client_id: clientId })).length
    const steal = await partnerConsent(A.token, clientId, challenge, { partner_id: B.id })
    expect(steal.status).toBe(403)
    expect(steal.data.redirect_to).toBeUndefined()
    expect((await grants.listMcpOauthGrants({ client_id: clientId })).length).toBe(before)
    // The picker list is A's own partner, never B's.
    const who = await api.get("/oauth/authorize/partner", { headers: bearer(A.token), ...ANY })
    expect(who.data.partners.map((p: any) => p.id)).toEqual([A.id])

    const a = await connect(A)
    const b = await connect(B)

    // B can read its own design through the tool; A cannot.
    expect((await tool(b.access, "get_design", { designId: designB })).ok).toBe(true)
    const read = await tool(a.access, "get_design", { designId: designB })
    expect(read.ok).toBe(false)
    expect(JSON.stringify(read)).not.toContain("B's private design")

    // A cannot change it either, confirm or not…
    const write = await tool(a.access, "update_design", {
      designId: designB,
      name: "taken over by A",
      confirm: true,
    })
    expect(write.ok).toBe(false)
    // …and a direct call with the token, skipping the tools, is a 404 too.
    const direct = await api.get(`/partners/designs/${designB}`, { headers: bearer(a.access), ...ANY })
    expect(direct.status).toBe(404)
    const directWrite = await api.put(
      `/partners/designs/${designB}`,
      { name: "taken over by A" },
      { headers: bearer(a.access), ...ANY }
    )
    expect(directWrite.status).toBeGreaterThanOrEqual(400)

    // Read the row back: B's design is exactly as B left it.
    const still = await api.get(`/partners/designs/${designB}`, { headers: bearer(B.token) })
    expect(still.data.design.name).toBe("B's private design")

    // A's list of designs never carries B's.
    const mine = await tool(a.access, "list_designs", {})
    expect(JSON.stringify(mine)).not.toContain(designB)
  })

  // ── 4. the wrong door ───────────────────────────────────────────────────
  it("refuses a partner token on /admin/* and /mcp/admin, and an admin token on /mcp/partner", async () => {
    const a = await connect(A)

    // Partner OAuth token → admin surface.
    for (const path of ["/admin/orders", "/admin/partners", "/admin/products", "/admin/users/me", "/admin/mcp/oauth-tokens"]) {
      const res = await api.get(path, { headers: bearer(a.access), ...ANY })
      expect({ path, status: res.status }).toEqual({ path, status: 401 })
    }
    expect((await mcp("/admin/mcp", a.access, rpc("tools/list", {}))).status).toBe(401)
    const onAdminMcp = await mcp("/mcp/admin", a.access, rpc("tools/list", {}))
    expect(onAdminMcp.status).toBe(401)
    expect(String(onAdminMcp.headers["www-authenticate"])).not.toContain("/mcp/partner")

    // A real ADMIN OAuth token → partner surface.
    const adm = await connectAdmin()
    const admTok = await exchange({
      grant_type: "authorization_code",
      client_id: adm.clientId,
      code: adm.code,
      code_verifier: adm.verifier,
      redirect_uri: REDIRECT,
    })
    expect(admTok.status).toBe(200)
    const adminAccess = admTok.data.access_token as string
    const adminClaims = jwt.decode(adminAccess) as any
    expect(adminClaims.actor_type).toBe("user")
    // It does work where it belongs — otherwise the refusals below prove nothing.
    expect((await mcp("/mcp/admin", adminAccess, rpc("tools/list", {}))).status).toBe(200)

    expectChallenge(await mcp("/mcp/partner", adminAccess, rpc("tools/list", {})))
    expect((await api.get("/partners/details", { headers: bearer(adminAccess), ...ANY })).status).toBe(401)
    expect((await mcp("/partners/mcp", adminAccess, rpc("tools/list", {}))).status).toBe(401)

    // A pasted partner sign-in token is not an OAuth token: wrong door too.
    expectChallenge(await mcp("/mcp/partner", A.token, rpc("tools/list", {})))
    // A plain admin sign-in token likewise.
    const adminLogin = (adm.adminHeaders.headers.Authorization as string).replace(/^Bearer /, "")
    expectChallenge(await mcp("/mcp/partner", adminLogin, rpc("tools/list", {})))

    // 🔴 The authorization row decides, not the shape of the token. These two
    // are signed with the server's own key, so only the row check stops them:
    //   a partner-shaped token pointing at the ADMIN authorization…
    const dressedUp = mintPartnerAccessToken({
      secret: jwtSecret(),
      partnerId: A.id,
      tokenId: adminClaims.mcp_oauth.token_id,
    })
    expectChallenge(await mcp("/mcp/partner", dressedUp, rpc("tools/list", {})))
    expect((await api.get("/partners/details", { headers: bearer(dressedUp), ...ANY })).status).toBe(401)
    //   …and partner A's authorization worn by partner B.
    const swapped = mintPartnerAccessToken({ secret: jwtSecret(), partnerId: B.id, tokenId: a.tokenId })
    expectChallenge(await mcp("/mcp/partner", swapped, rpc("tools/list", {})))
    expect((await api.get("/partners/details", { headers: bearer(swapped), ...ANY })).status).toBe(401)

    // And A's real token still works: nothing above broke the happy path.
    expect((await mcp("/mcp/partner", a.access, rpc("tools/list", {}))).status).toBe(200)
  })

  // ── 5. a code is for one resource ───────────────────────────────────────
  it("binds a code to its resource: an admin code cannot become a partner token, or the reverse", async () => {
    // Admin code, asked to become a partner token.
    const adm = await connectAdmin()
    const adminBase = {
      grant_type: "authorization_code",
      client_id: adm.clientId,
      code: adm.code,
      code_verifier: adm.verifier,
      redirect_uri: REDIRECT,
    }
    const crossed = await exchange({ ...adminBase, resource: PARTNER_RESOURCE })
    expect(crossed.status).toBe(400)
    expect(crossed.data.error).toBe("invalid_target")
    // Redeemed honestly it is an ADMIN token, and /mcp/partner refuses it.
    const honest = await exchange(adminBase)
    expect(honest.status).toBe(200)
    expect((jwt.decode(honest.data.access_token) as any).actor_type).toBe("user")
    expectChallenge(await mcp("/mcp/partner", honest.data.access_token, rpc("tools/list", {})))
    // Nor can its refresh token be pointed at the partner resource.
    const refreshCrossed = await exchange({
      grant_type: "refresh_token",
      client_id: adm.clientId,
      refresh_token: honest.data.refresh_token,
      resource: PARTNER_RESOURCE,
    })
    expect(refreshCrossed.status).toBe(400)
    expect(refreshCrossed.data.error).toBe("invalid_target")

    // Partner code, asked to become an admin token.
    const clientId = await registerClient()
    const p = pkce()
    const consent = await partnerConsent(A.token, clientId, p.challenge)
    const partnerBase = {
      grant_type: "authorization_code",
      client_id: clientId,
      code: codeOf(consent.data.redirect_to),
      code_verifier: p.verifier,
      redirect_uri: REDIRECT,
    }
    const reverse = await exchange({ ...partnerBase, resource: ADMIN_RESOURCE })
    expect(reverse.status).toBe(400)
    expect(reverse.data.error).toBe("invalid_target")
    // With no resource named, it is STILL a partner token — the code decides.
    const plain = await exchange(partnerBase)
    expect(plain.status).toBe(200)
    expect(jwt.decode(plain.data.access_token)).toMatchObject({ actor_type: "partner", actor_id: A.id })
    expect((await mcp("/mcp/admin", plain.data.access_token, rpc("tools/list", {}))).status).toBe(401)
    expect((await api.get("/admin/orders", { headers: bearer(plain.data.access_token), ...ANY })).status).toBe(401)

    // The consent endpoints do not cross either.
    const c2 = await registerClient()
    const p2 = pkce()
    //   a partner sign-in at the admin consent endpoint
    const partnerAtAdmin = await api.post("/oauth/authorize/consent", consentBody(c2, p2.challenge, { level: "dangerous" }), {
      headers: bearer(A.token),
      ...ANY,
    })
    expect(partnerAtAdmin.status).toBe(401)
    //   an admin sign-in at the partner consent endpoint
    const adminAtPartner = await api.post(
      "/oauth/authorize/partner-consent",
      consentBody(c2, p2.challenge, { resource: PARTNER_RESOURCE, partner_id: A.id }),
      { ...adm.adminHeaders, ...ANY }
    )
    expect(adminAtPartner.status).toBe(401)
    //   an admin approving a request that names the partner resource
    const adminForPartner = await api.post(
      "/oauth/authorize/consent",
      consentBody(c2, p2.challenge, { level: "read", resource: PARTNER_RESOURCE }),
      { ...adm.adminHeaders, ...ANY }
    )
    expect(adminForPartner.status).toBe(400)
    expect(adminForPartner.data.error).toBe("invalid_target")
    //   a partner allowing a request that names the admin resource
    const partnerForAdmin = await partnerConsent(A.token, c2, p2.challenge, { resource: ADMIN_RESOURCE })
    expect(partnerForAdmin.status).toBe(400)
    expect(partnerForAdmin.data.error).toBe("invalid_target")
  })

  // ── 6. disconnect means now ─────────────────────────────────────────────
  it("stops a disconnected token at once, and lets a partner see and disconnect only their own apps", async () => {
    const a = await connect(A, "ChatGPT")
    const a2 = await connect(A, "Claude")
    const b = await connect(B, "ChatGPT")

    const list = await api.get("/partners/connected-apps", { headers: bearer(A.token), ...ANY })
    expect(list.status).toBe(200)
    expect(list.data.connected_apps.map((t: any) => t.id).sort()).toEqual([a.tokenId, a2.tokenId].sort())
    expect(list.data.connected_apps.find((t: any) => t.id === a.tokenId)).toMatchObject({
      client_name: "ChatGPT",
      connected_by: A.email,
      revoked_at: null,
    })
    // Nothing secret is listed.
    expect(JSON.stringify(list.data)).not.toContain("refresh_token_hash")

    // B cannot disconnect A's app: 404, and it keeps working.
    const foreign = await api.delete(`/partners/connected-apps/${a.tokenId}`, { headers: bearer(B.token), ...ANY })
    expect(foreign.status).toBe(404)
    expect((await mcp("/mcp/partner", a.access, rpc("tools/list", {}))).status).toBe(200)
    // A connected app cannot manage connections, its own included.
    expect((await api.get("/partners/connected-apps", { headers: bearer(a.access), ...ANY })).status).toBe(403)
    expect((await api.delete(`/partners/connected-apps/${a2.tokenId}`, { headers: bearer(a.access), ...ANY })).status).toBe(403)

    // A disconnects ChatGPT.
    const gone = await api.delete(`/partners/connected-apps/${a.tokenId}`, { headers: bearer(A.token), ...ANY })
    expect(gone.status).toBe(200)
    expect((await tokenRow(a.tokenId)).revoked_at).not.toBeNull()

    // 🔴 The very next request with the still-unexpired token is refused —
    // on the MCP endpoint (with the challenge) and on a partner route directly.
    expectChallenge(await mcp("/mcp/partner", a.access, rpc("tools/list", {})))
    expect((await api.get("/partners/details", { headers: bearer(a.access), ...ANY })).status).toBe(401)
    // And it cannot be refreshed back to life.
    const refresh = await exchange({ grant_type: "refresh_token", client_id: a.clientId, refresh_token: a.refresh })
    expect(refresh.status).toBe(400)

    // The other two connections are untouched.
    expect((await mcp("/mcp/partner", a2.access, rpc("tools/list", {}))).status).toBe(200)
    expect((await mcp("/mcp/partner", b.access, rpc("tools/list", {}))).status).toBe(200)
    const after = await api.get("/partners/connected-apps", { headers: bearer(A.token), ...ANY })
    expect(after.data.connected_apps.find((t: any) => t.id === a.tokenId).revoked_at).not.toBeNull()

    // The client's own revoke (RFC 7009) does the same.
    const rev = await api.post("/oauth/revoke", form({ token: a2.refresh, client_id: a2.clientId }), {
      headers: FORM,
      ...ANY,
    })
    expect(rev.status).toBe(200)
    expectChallenge(await mcp("/mcp/partner", a2.access, rpc("tools/list", {})))

    // The admin list of MCP authorizations does not mix partner connections in.
    const adminList = await api.get("/admin/mcp/oauth-tokens", { ...(await getAuthHeaders(api)), ...ANY })
    expect(adminList.status).toBe(200)
    expect(adminList.data.tokens.map((t: any) => t.id)).not.toContain(b.tokenId)
  })

  // ── 7. expiry, and no way around it ─────────────────────────────────────
  it("answers an expired token with the challenge, and offers no route to a longer-lived credential", async () => {
    const a = await connect(A)
    const row = await tokenRow(a.tokenId)

    // The same authorization, an access token that ran out a minute ago.
    const expired = mintPartnerAccessToken({
      secret: jwtSecret(),
      partnerId: A.id,
      authIdentityId: row.auth_identity_id,
      tokenId: a.tokenId,
      expiresInSec: -60,
    })
    expectChallenge(await mcp("/mcp/partner", expired, rpc("tools/list", {})))
    expect((await api.get("/partners/details", { headers: bearer(expired), ...ANY })).status).toBe(401)

    // 🔴 /partners/auth/refresh renews an expired PARTNER SIGN-IN token for 30
    // days. It must not do that for a connected app's token, expired or live:
    // what came back would be an ordinary sign-in a disconnect cannot reach.
    // The expired one is stopped by the refresh route itself (401); the live
    // one never reaches it (403 from the connected-app guard).
    const renewExpired = await api.post("/partners/auth/refresh", {}, { headers: bearer(expired), ...ANY })
    expect(renewExpired.status).toBe(401)
    expect(renewExpired.data.token).toBeUndefined()
    const renewLive = await api.post("/partners/auth/refresh", {}, { headers: bearer(a.access), ...ANY })
    expect(renewLive.status).toBe(403)
    expect(renewLive.data.token).toBeUndefined()
    // (It still works for a real sign-in token.)
    const real = await api.post("/partners/auth/refresh", {}, { headers: bearer(A.token), ...ANY })
    expect(real.status).toBe(200)

    // No sign-in route takes it: no session cookie, no fresh token, no MFA changes.
    const asApp = { headers: bearer(a.access), ...ANY }
    expect((await api.post("/auth/token/refresh", {}, asApp)).status).toBe(403)
    expect((await api.post("/auth/session", {}, asApp)).status).toBe(403)
    expect((await api.get("/auth/mfa/factors", asApp)).status).toBe(403)
    expect((await api.post("/auth/mfa/factors", { provider: "totp" }, asApp)).status).toBe(403)
    // No long-lived key, no extra login, no second connection for itself.
    expect((await api.get("/partners/api-keys", { headers: bearer(a.access), ...ANY })).status).toBe(403)
    expect((await api.post("/partners/api-keys", { title: "x" }, { headers: bearer(a.access), ...ANY })).status).toBe(403)
    expect(
      (await api.post("/partners/admins", { email: "x@jyt.test", first_name: "X" }, { headers: bearer(a.access), ...ANY }))
        .status
    ).toBe(403)
    const c = await registerClient()
    const again = await partnerConsent(a.access, c, pkce().challenge)
    expect(again.status).toBe(403)

    // The live token is still good for its real job.
    expect((await tool(a.access, "get_partner_details")).ok).toBe(true)

    // A connection ends when the person who made it stops being an active admin.
    const partnerService: any = getContainer().resolve(PARTNER_MODULE)
    await partnerService.updatePartnerAdmins({ id: row.user_id, is_active: false })
    const refused = await exchange({ grant_type: "refresh_token", client_id: a.clientId, refresh_token: a.refresh })
    expect(refused.status).toBe(400)
    expect((await tokenRow(a.tokenId)).revoked_at).not.toBeNull()
    expectChallenge(await mcp("/mcp/partner", a.access, rpc("tools/list", {})))
  })

  // ── 8. two-step sign-in ─────────────────────────────────────────────────
  it("issues no code until two-step sign-in is finished, for a partner and for an admin", async () => {
    /** Turn on an authenticator app for whoever `token` signs in as. */
    const enableTotp = async (token: string) => {
      const start = await api.post("/auth/mfa/factors", { provider: "totp" }, { headers: bearer(token), ...ANY })
      expect({ status: start.status, body: start.data?.message }).toEqual({ status: 200, body: undefined })
      const secret = start.data.secret as string
      const on = await api.post(
        `/auth/mfa/factors/${start.data.mfa_factor.id}/verify`,
        { code: totp(secret) },
        { headers: bearer(token), ...ANY }
      )
      expect(on.status).toBe(200)
      expect(on.data.mfa_factor.status).toBe("enabled")
      return secret
    }

    // ── partner ──
    const secret = await enableTotp(A.token)
    const clientId = await registerClient()
    const { challenge, verifier } = pkce()

    // 🔴 A sign-in token from BEFORE two-step was turned on says nothing about
    // a second factor. The database does. No code, and no partner list.
    const stale = await partnerConsent(A.token, clientId, challenge)
    expect(stale.status).toBe(403)
    expect(stale.data.redirect_to).toBeUndefined()
    expect((await api.get("/oauth/authorize/partner", { headers: bearer(A.token), ...ANY })).status).toBe(403)

    // The password alone now returns a challenge and a token with no partner.
    const first = await api.post("/auth/partner/emailpass", { email: A.email, password: PASSWORD }, ANY)
    expect(first.status).toBe(200)
    expect(first.data.mfa_required).toBe(true)
    expect((jwt.decode(first.data.token) as any).actor_id).toBeFalsy()
    // 🔴 That first-step token gets no code either.
    const half = await partnerConsent(first.data.token, clientId, challenge)
    expect([401, 403]).toContain(half.status)
    expect(half.data.redirect_to).toBeUndefined()
    const grants: any = getContainer().resolve(MCP_OAUTH_MODULE)
    expect(await grants.listMcpOauthGrants({ client_id: clientId })).toHaveLength(0)

    // A wrong code does not finish the step.
    const bad = await api.post(
      `/auth/mfa/challenges/${first.data.mfa_challenge.id}/verify`,
      { method: "totp", code: "000000" },
      { headers: bearer(first.data.token), ...ANY }
    )
    expect(bad.status).toBeGreaterThanOrEqual(400)

    // The right one does (next time step: a code is not accepted twice).
    const second = await api.post("/auth/partner/emailpass", { email: A.email, password: PASSWORD }, ANY)
    const done = await api.post(
      `/auth/mfa/challenges/${second.data.mfa_challenge.id}/verify`,
      { method: "totp", code: totp(secret, Date.now() + 30_000) },
      { headers: bearer(second.data.token), ...ANY }
    )
    expect(done.status).toBe(200)
    const full = done.data.token as string
    expect(jwt.decode(full)).toMatchObject({ actor_id: A.id, mfa_enabled: true })

    const ok = await partnerConsent(full, clientId, challenge)
    expect(ok.status).toBe(200)
    const tok = await exchange({
      grant_type: "authorization_code",
      client_id: clientId,
      code: codeOf(ok.data.redirect_to),
      code_verifier: verifier,
      redirect_uri: REDIRECT,
    })
    expect(tok.status).toBe(200)
    expect((await tool(tok.data.access_token, "get_partner_details")).ok).toBe(true)

    // ── admin: the same rule on the existing admin consent endpoint ──
    const admin = await getAuthHeaders(api)
    const adminToken = (admin.headers.Authorization as string).replace(/^Bearer /, "")
    await enableTotp(adminToken)
    const c2 = await registerClient("Admin client")
    const staleAdmin = await api.post(
      "/oauth/authorize/consent",
      consentBody(c2, pkce().challenge, { level: "read" }),
      { ...admin, ...ANY }
    )
    expect(staleAdmin.status).toBe(403)
    expect(staleAdmin.data.redirect_to).toBeUndefined()
    expect(await grants.listMcpOauthGrants({ client_id: c2 })).toHaveLength(0)
  })

  // ── 9. the stage tools, called ──────────────────────────────────────────
  it("drives a two-stage job through the five stage tools, and keeps an outsider's token out of it", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data

    const producer = await newPartner("producer")
    const makerA = await newPartner("stitcher")
    const makerB = await newPartner("embroiderer")
    const outsider = A

    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${producer.id}`,
      slug: `producer-${producer.id.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({
      partner_id: producer.id,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
    const rate = (partnerId: string, technique: string) =>
      createCapabilityRateWorkflow(container).run({
        input: {
          partner_id: partnerId,
          technique,
          unit: "piece",
          price_low: 1000,
          price_high: 1500,
          setup_fee: 0,
          lead_days: 10,
          source: "partner_quoted",
          status: "confirmed",
        } as any,
      })
    await rate(makerA.id, "stitching")
    await rate(makerB.id, "hand_embroidery")

    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string) => {
      const id = (await adminPost("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}` })).stock_location
        .id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      return id
    }
    const producerHome = await warehouse(producer.id, "Producer")
    await warehouse(makerA.id, "Stitcher")
    const bHome = await warehouse(makerB.id, "Embroiderer")

    const as = (p: Partner) => ({ headers: bearer(p.token) })
    const designId = (
      await api.post(
        "/partners/designs",
        { name: "Two stage top", description: "two stages", design_type: "Original", priority: "High" },
        as(producer)
      )
    ).data.design.id as string

    const ask = async (body: any) =>
      (await api.post(`/partners/designs/${designId}/estimate-requests`, body, as(producer))).data.estimate_request
    const r1 = await ask({ maker_ids: [makerA.id], facets: { technique: "stitching", quantity: 6 } })
    const r2 = await ask({
      maker_ids: [makerB.id],
      facets: { technique: "hand_embroidery", quantity: 6 },
      after_request_id: r1.id,
    })
    await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 780 }, as(makerA))
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, as(makerB))

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const acceptAndPay = async (req: any) => {
      const res = await api.post(
        `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
        { response_id: req.estimates[0].response_id, payment_mode: "full" },
        as(producer)
      )
      const rows = await bills.listPurchaseBillPayments({ bill_id: res.data.bill.id, status: "pending" })
      const out = await processPayuLinkWebhook(
        container,
        { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
        { verifyTransaction: (async (_t: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
      )
      expect(out.completed).toBe(true)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: res.data.bill.id })
      return job
    }
    const jobA = await acceptAndPay(r1)
    const jobB = await acceptAndPay(r2)
    const runA = jobA.production_run_id as string
    const runB = jobB.production_run_id as string
    expect((await runs.retrieveProductionRun(runB)).status).toBe("approved")

    // Everyone connects an app. From here on, every step is a tool call.
    const [pTok, aTok, bTok, xTok] = await Promise.all([
      connect(producer),
      connect(makerA),
      connect(makerB),
      connect(outsider),
    ]).then((cs) => cs.map((c) => c.access))

    // get_run_stage — the maker and the producer see it…
    const waiting = await tool(bTok, "get_run_stage", { id: runB })
    expect(waiting.ok).toBe(true)
    expect(waiting.data.stage).toMatchObject({ run_id: runB, waiting: true, viewer_role: "maker" })
    expect((await tool(pTok, "get_run_stage", { id: runB })).data.stage.viewer_role).toBe("producer")

    // 🔴 …and an outsider's token gets a 404 on the run, the stage, the design
    // and the estimate request, through the tools and directly.
    for (const [name, args] of [
      ["get_run_stage", { id: runB }],
      ["get_run_stage", { id: runA }],
      ["get_production_run", { id: runA }],
      ["get_design", { designId }],
      ["get_design_inquiry", { inquiryId: r1.id }],
    ] as const) {
      const res = await tool(xTok, name, args as any)
      expect({ name, ok: res.ok }).toEqual({ name, ok: false })
      expect(String(res.error)).toMatch(/responded 40[34]/)
    }
    for (const path of [
      `/partners/production-runs/${runA}/stage`,
      `/partners/production-runs/${runA}`,
      `/partners/designs/${designId}`,
    ]) {
      const res = await api.get(path, { headers: bearer(xTok), ...ANY })
      expect({ path, status: res.status }).toEqual({ path, status: 404 })
    }
    // The estimate list of someone else's design is refused too (this route
    // answers 400 rather than 404 — its behaviour for any non-owner) and
    // carries nothing of the producer's.
    const estimates = await api.get(`/partners/designs/${designId}/estimate-requests`, { headers: bearer(xTok), ...ANY })
    expect(estimates.status).toBeGreaterThanOrEqual(400)
    expect(JSON.stringify(estimates.data)).not.toContain(r1.id)
    // The producer, on the same route with their own app's token, sees them.
    const own = await api.get(`/partners/designs/${designId}/estimate-requests`, { headers: bearer(pTok), ...ANY })
    expect(own.status).toBe(200)
    expect(JSON.stringify(own.data)).toContain(r1.id)

    // Maker A does the stitching.
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${runA}/${step}`, {}, as(makerA))
    }
    await api.post(`/partners/production-runs/${runA}/complete`, { produced_quantity: 6 }, as(makerA))

    // send_pieces_to_next_stage — 🔴 stops at the confirm rail first.
    const rail = await tool(aTok, "send_pieces_to_next_stage", { id: runA, notes: "6 tops, by hand" })
    expect(rail.requires_confirmation).toBe(true)
    expect((await tool(aTok, "get_run_stage", { id: runA })).data.stage.outgoing).toHaveLength(0)
    // 🔴 an outsider cannot send them on even WITH confirm, and nothing moves.
    const hijack = await tool(xTok, "send_pieces_to_next_stage", { id: runA, confirm: true })
    expect(hijack.ok).toBe(false)
    expect((await tool(aTok, "get_run_stage", { id: runA })).data.stage.outgoing).toHaveLength(0)
    // A `dry_run` rehearses and sends nothing.
    const rehearsal = await tool(aTok, "send_pieces_to_next_stage", { id: runA, dry_run: true })
    expect(rehearsal.dry_run).toBe(true)
    expect((await tool(aTok, "get_run_stage", { id: runA })).data.stage.outgoing).toHaveLength(0)

    const sent = await tool(aTok, "send_pieces_to_next_stage", { id: runA, notes: "6 tops, by hand", confirm: true })
    expect(sent.ok).toBe(true)
    // The destination is B's own warehouse, never the caller's choice.
    expect(sent.data).toMatchObject({
      next_stage_run_id: runB,
      handover: { to_location_id: bHome, quantity: 6 },
    })
    // Read it back: one hand-on, and the note survived the dispatcher (a body
    // field missing from `bodyParams` is dropped in silence).
    const outgoing = (await tool(aTok, "get_run_stage", { id: runA })).data.stage.outgoing
    expect(outgoing).toHaveLength(1)
    expect(outgoing[0].notes).toBe("6 tops, by hand")

    // confirm_pieces_received
    const stageB = (await tool(bTok, "get_run_stage", { id: runB })).data.stage
    expect(stageB.incoming).toHaveLength(1)
    const transferId = stageB.incoming[0].id as string
    expect((await tool(bTok, "confirm_pieces_received", { id: runB, transfer_id: transferId })).requires_confirmation).toBe(true)
    expect((await tool(xTok, "confirm_pieces_received", { id: runB, transfer_id: transferId, confirm: true })).ok).toBe(false)
    expect((await runs.retrieveProductionRun(runB)).status).toBe("approved")
    const got = await tool(bTok, "confirm_pieces_received", { id: runB, transfer_id: transferId, confirm: true })
    expect(got.ok).toBe(true)
    expect(got.data.received).toMatchObject({ status: "delivered", received_quantity: 6 })
    expect((await runs.retrieveProductionRun(runB)).status).toBe("sent_to_partner")

    // send_material_to_maker (the producer) → confirm_material_received (maker B)
    const item = (await adminPost("/admin/inventory-items", { title: "Silk", sku: `silk-${runB.slice(-8)}` })).inventory_item
      .id as string
    await adminPost(`/admin/inventory-items/${item}/location-levels`, { location_id: producerHome, stocked_quantity: 10 })
    await adminPost(`/admin/designs/${designId}/inventory`, { inventoryIds: [item] })
    const lendArgs = { designId, run_id: runB, inventory_item_id: item, quantity: 3, return_leftovers: true }
    expect((await tool(pTok, "send_material_to_maker", lendArgs)).requires_confirmation).toBe(true)
    // Not the producer's design for anyone else.
    expect((await tool(xTok, "send_material_to_maker", { ...lendArgs, confirm: true })).ok).toBe(false)
    expect((await tool(bTok, "send_material_to_maker", { ...lendArgs, confirm: true })).ok).toBe(false)
    const lent = await tool(pTok, "send_material_to_maker", { ...lendArgs, confirm: true })
    expect(lent.ok).toBe(true)
    expect(lent.data.material_handoff).toMatchObject({
      from_location_id: producerHome,
      to_location_id: bHome,
      for_production_run_id: runB,
      quantity: 3,
    })

    const materialId = lent.data.material_handoff.id as string
    expect((await tool(bTok, "get_run_stage", { id: runB })).data.stage.materials_incoming).toHaveLength(1)
    expect((await tool(bTok, "confirm_material_received", { id: runB, transfer_id: materialId })).requires_confirmation).toBe(true)
    expect((await tool(xTok, "confirm_material_received", { id: runB, transfer_id: materialId, confirm: true })).ok).toBe(false)
    const counted = await tool(bTok, "confirm_material_received", { id: runB, transfer_id: materialId, confirm: true })
    expect(counted.ok).toBe(true)
    expect(counted.data.received).toMatchObject({ moved: true, quantity: 3 })

    // Read the stock back: it really moved, once.
    const inventory: any = container.resolve(Modules.INVENTORY)
    const level = async (loc: string) =>
      Number((await inventory.listInventoryLevels({ inventory_item_id: item, location_id: loc }))[0]?.stocked_quantity ?? 0)
    expect(await level(producerHome)).toBe(7)
    expect(await level(bHome)).toBe(3)

    // Wait out the async completion subscribers so they don't bleed into other suites.
    for (let i = 0; i < 40; i++) {
      const j = (await bills.listPurchaseBillJobs({ id: jobA.id }))[0]
      if (j?.quality_check_task_id && j.quality_check_task_id !== "claiming") break
      await new Promise((r) => setTimeout(r, 250))
    }
  })
})
