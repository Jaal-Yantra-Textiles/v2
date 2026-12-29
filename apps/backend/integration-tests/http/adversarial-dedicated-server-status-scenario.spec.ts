/**
 * ADVERSARIAL: the dedicated server status. Someone else's server, forged and
 * replayed reports, a server that hangs or talks too much, and a search of
 * every answer for things that must never leave JYT.
 */
import { randomUUID } from "node:crypto"
import jwt from "jsonwebtoken"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { dedicatedWorld, keyPair, NEW, OLD, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import syncJob from "../../src/jobs/sync-jyt-maker-orders"
import { LINK_AUDIENCE, linkBodyHash, linkRequest, signLinkToken } from "../../src/lib/jyt-link"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"

jest.setTimeout(240 * 1000)

const REPORT = { commit: OLD.commit, built_at: "2026-12-20T10:00:00.000Z", link_version: 1, sync: {}, maker_products: 0 }
const TARGET = { method: "POST", path: "/link/server" }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("adversarial: dedicated server status", () => {
    let net: Net
    let w: Awaited<ReturnType<typeof dedicatedWorld>>
    beforeEach(async () => {
      net = await startNet()
      w = await dedicatedWorld(api, getContainer(), net)
    })
    afterEach(async () => {
      resetDedicatedEnv()
      await net.close()
    })

    const send = (token: string | null, body: unknown = REPORT) =>
      api
        .post("/link/server", body, { headers: token ? { authorization: `Bearer ${token}` } : {} })
        .catch((e: any) => e.response)
    const rows = () => (getContainer().resolve(JYT_LINK_MODULE) as any).listLinkServers({}, { take: 50 })
    /** A token with every field right except what the test bends. */
    const forge = (key: string, claims: Record<string, unknown>, over: Record<string, unknown> = {}, body: unknown = REPORT) =>
      jwt.sign({ bh: linkBodyHash(body), rq: "POST /link/server", ...claims }, key, {
        algorithm: "ES256", issuer: w.audience.seller, audience: LINK_AUDIENCE, subject: w.seller.id,
        jwtid: randomUUID(), expiresIn: 60, ...over,
      } as any)

    it("one partner never sees another's server, whatever they add to the address", async () => {
      await syncJob(getContainer()) // the seller's server reports
      const theirs = await w.status(w.other)
      expect(theirs.server.version).toBeNull()
      expect(theirs.server.last_heard_at).toBeNull()
      for (const q of [`?partner_id=${w.seller.id}`, `?id=${w.seller.id}`, `?audience=${w.audience.seller}`]) {
        const res = await api.get(`/partners/me/instance/status${q}`, w.shared.headers)
        expect(res.data).toEqual({ plan: "shared", server: null, checklist: [] })
      }
    })

    it("nobody reads it without signing in, and a partner cannot read the staff copy", async () => {
      const code = async (p: Promise<any>) => (await p.catch((e: any) => e.response)).status
      expect(await code(api.get("/partners/me/instance/status"))).toBe(401)
      expect(await code(api.get(`/admin/partners/${w.seller.id}/dedicated-server`))).toBe(401)
      expect(await code(api.get(`/admin/partners/${w.seller.id}/dedicated-server`, w.seller.headers))).toBe(401)
    })

    it("a report nobody's server signed is refused and leaves no trace", async () => {
      const stranger = keyPair().privateKey
      const own = w.keys.seller.privateKey
      const tries: Array<[string, string | null]> = [
        ["no token", null],
        ["a stranger's key", forge(stranger, {})],
        ["the other server's key, claiming to be the seller's", forge(w.keys.other.privateKey, {})],
        ["the seller's key, speaking for the other partner", forge(own, {}, { subject: w.other.id })],
        ["signed for another request", forge(own, { rq: "POST /link/network" })],
        ["no request named and no fingerprint", forge(own, { rq: undefined, bh: undefined })],
        ["good for an hour", forge(own, {}, { expiresIn: 3600 })],
        ["alg none", jwt.sign({ iss: w.audience.seller, sub: w.seller.id }, "", { algorithm: "none" })],
      ]
      for (const [what, token] of tries) {
        expect({ what, status: (await send(token)).status }).toEqual({ what, status: 401 })
      }
      expect(await rows()).toEqual([])
    })

    it("a caught report cannot be sent again, nor its words changed", async () => {
      const token = signLinkToken(REPORT, TARGET)
      expect((await send(signLinkToken(REPORT, TARGET), { ...REPORT, commit: NEW.commit })).status).toBe(401)
      expect((await send(token)).status).toBe(200)
      w.speakAs("seller", NEW)
      await linkRequest("/link/server", { body: { ...REPORT, commit: NEW.commit } })
      expect((await send(token)).status).toBe(401) // the old one, again
      expect((await w.status(w.seller)).server.version.commit).toBe("bbbbbbb")
    })

    it("a server's own report cannot name another partner or carry anything extra", async () => {
      for (const extra of [{ partner_id: w.other.id }, { note: "<script>" }, { sync: { production: "ECONNREFUSED 10.0.0.5" } }]) {
        const body = { ...REPORT, ...extra }
        expect((await send(signLinkToken(body, TARGET), body)).status).toBe(400)
      }
      expect(await rows()).toEqual([])
    })

    it("a build date from the future is not shown", async () => {
      await linkRequest("/link/server", { body: { ...REPORT, built_at: "2999-01-01T00:00:00.000Z" } })
      expect((await w.status(w.seller)).server.version).toEqual({ commit: "aaaaaaa", built_at: null })
    })

    it("two calls landing together keep both of their marks", async () => {
      await Promise.all([
        linkRequest("/link/server", { body: REPORT }),
        linkRequest("/link/production/status"),
        linkRequest("/link/production/designs", { body: { bad: 1 } }).catch(() => null),
      ])
      await new Promise((r) => setTimeout(r, 1000))
      const all = await rows()
      expect(all).toHaveLength(1)
      expect(all[0].commit).toBe(OLD.commit)
      expect(all[0].last_calls).toMatchObject({ updates: { ok: true }, production: { ok: false } })
    })

    it("a server that never finishes answering: the partner still gets the page, quickly", async () => {
      net.health = () => undefined
      const t = Date.now()
      const s = await w.status(w.seller)
      expect(Date.now() - t).toBeLessThan(6000)
      expect(s.server.answering).toBe(false)
    })

    it("a server that sends us elsewhere is not followed and not called answering", async () => {
      let followed = false
      net.health = (res) => {
        if (followed) return res.end("OK")
        followed = true
        res.statusCode = 302
        res.setHeader("location", `${net.url}/health`)
        res.end()
      }
      expect((await w.status(w.seller)).server.answering).toBe(false)
    })

    it("two entries claiming one name: not connected", async () => {
      await syncJob(getContainer())
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: w.seller.id, audience: "same.test", api_url: net.url, instance_public_key: w.keys.seller.publicKey },
        { partner_id: w.other.id, audience: "same.test", api_url: net.url, instance_public_key: w.keys.other.publicKey },
      ])
      expect((await w.check("link")).state).toBe("needs_jyt")
    })

    it("no address, key, key name or digest in any answer, however much the server says", async () => {
      net.health = (res) => {
        res.setHeader("x-leak", "LEAK_HEADER")
        res.end(JSON.stringify({ JWT_SECRET: "LEAK_BODY", host: "10.9.8.7" }))
      }
      w.registry({ storefront_publishable_key: "pk_LEAK", storefront_hosts: ["leak-shop.example"] })
      await syncJob(getContainer())
      const answers = JSON.stringify([
        await w.status(w.seller),
        (await api.get(`/admin/partners/${w.seller.id}/dedicated-server`, w.admin)).data,
      ])
      const port = net.url.split(":").pop()!
      for (const bad of [
        "LEAK", "leak-shop", "10.9.8.7", "127.0.0.1", port, "http://", "https://", "sha256", "BEGIN", "pk_", "ghcr",
        w.audience.seller, w.audience.other, w.seller.id, "JYT_", "SECRET", OLD.commit,
      ]) {
        expect({ bad, found: answers.includes(bad) }).toEqual({ bad, found: false })
      }
    })
  })
})
