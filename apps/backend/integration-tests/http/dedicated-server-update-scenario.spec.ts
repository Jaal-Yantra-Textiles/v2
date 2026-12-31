/** The nightly update of a dedicated server, JYT's side, over the signed link. */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { dedicatedWorld, NEW, OLD, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { noteMainBuild } from "../../src/lib/dedicated-server-update"
import { linkRequest } from "../../src/lib/jyt-link"

jest.setTimeout(240 * 1000)
const MIN = 60_000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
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

  const ask = (commit = NEW.commit) => linkRequest(`/link/server/update?commit=${commit}`)
  /** Main runs `commit` from `from` to `to` minutes ago, writing it down every 10. */
  const mainRan = async (commit: string, from: number, to: number) => {
    for (let m = from; m >= to; m -= 10) await noteMainBuild(getContainer(), { commit, now: new Date(Date.now() - m * MIN) })
  }
  const report = (over: any = {}) => ({
    result: "went_back", reason: "not_healthy", from: OLD.commit, to: NEW.commit, db: "unchanged", at: new Date(Date.now() - 5 * MIN).toISOString(), ...over,
  })
  const send = (body: any) => linkRequest("/link/server/update", { body })
  const notices = async () =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" })).filter((n: any) => n.data?.metadata?.kind === "dedicated_server_update")

  describe("a dedicated server's nightly update", () => {
    it("the same version for a full day; pulled back means no, and back again starts over", async () => {
      expect(await ask()).toEqual({ allowed: false, reason: "not_known" })
      await mainRan(NEW.commit, 23 * 60, 0)
      expect(await ask()).toEqual({ allowed: false, reason: "not_a_day_yet" })
      const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.raw(`delete from main_build_run`)
      await mainRan(NEW.commit, 24 * 60 + 20, 0)
      expect(await ask()).toEqual({ allowed: true, reason: "ok" })
      expect(await ask(OLD.commit)).toEqual({ allowed: false, reason: "main_runs_another" })

      await noteMainBuild(getContainer(), { commit: OLD.commit })
      expect(await ask()).toEqual({ allowed: false, reason: "main_runs_another" })
      await noteMainBuild(getContainer(), { commit: NEW.commit, now: new Date(Date.now() + 1000) })
      expect((await ask()).allowed).toBe(false)
    })

    it("a long silence of main ends the day; a build that does not know itself writes nothing", async () => {
      await mainRan(NEW.commit, 30 * 60, 10 * 60)
      await mainRan(NEW.commit, 8 * 60, 0)
      expect(await ask()).toEqual({ allowed: false, reason: "not_a_day_yet" })
      expect(await noteMainBuild(getContainer(), { commit: null })).toEqual({ noted: false })
    })

    it("a failure is on the page and tells staff once, however often it is sent", async () => {
      expect((await w.status(w.seller)).server.last_update).toBeNull()
      const failed = report({ db: "changed" })
      await send(failed)
      await send(failed)
      expect((await w.status(w.seller)).server.last_update).toEqual({ result: "went_back", at: failed.at })
      expect((await w.status(w.other)).server.last_update).toBeNull()
      const told = await notices()
      expect(told).toHaveLength(1)
      expect(told[0].data.description).toMatch(/not safe/)
      expect(told[0].data.metadata.partner_id).toBe(w.seller.id)

      // An older message arriving late does not replace it; a good night does.
      await send(report({ result: "updated", reason: null, at: new Date(Date.now() - 60 * MIN).toISOString() }))
      expect((await w.status(w.seller)).server.last_update.result).toBe("went_back")
      await send(report({ result: "updated", reason: null, at: new Date().toISOString() }))
      expect((await w.status(w.seller)).server.last_update.result).toBe("updated")
      expect(await notices()).toHaveLength(1)
    })

    it("a clock far ahead does not keep later news out", async () => {
      await send(report({ at: "2099-01-01T00:00:00Z" }))
      await new Promise((r) => setTimeout(r, 1100))
      await send(report({ result: "updated", reason: null, at: new Date().toISOString() }))
      expect((await w.status(w.seller)).server.last_update.result).toBe("updated")
    })

    it("nobody else can ask or report, and nothing extra is taken", async () => {
      const status = (p: Promise<any>) => p.then(() => 200, (e: any) => e.status ?? e.response?.status)
      expect(await status(api.get(`/link/server/update?commit=${NEW.commit}`))).toBe(401)
      expect(await status(api.post("/link/server/update", report()))).toBe(401)
      expect(await status(send(report({ partner_id: w.other.id })))).toBe(400)
      expect(await status(send(report({ reason: "see 10.0.0.1" })))).toBe(400)
      expect(await status(linkRequest("/link/server/update?commit=abc1234"))).toBe(400)
      expect((await w.status(w.other)).server.last_update).toBeNull()
      expect(await notices()).toHaveLength(0)
    })
  })
})
