/**
 * Claude for chosen partners: who may use it, who pays, and the monthly limit,
 * over the real routes and a real database. Claude and today's model are
 * stand-ins; no request leaves the machine.
 */
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { fakeClaude, type FakeStep } from "../../src/lib/partner-claude/__tests__/fake-claude"
import { clearRestingKeys } from "../../src/lib/partner-claude/provider"
import { reserveTurn, settleTurn, TURN_RESERVE_MICROS } from "../../src/lib/partner-claude/ledger"
import { AI_USAGE_MODULE } from "../../src/modules/ai_usage"
import { PARTNER_MCP_TOOLS } from "../../src/api/partners/mcp/lib/registry"

jest.setTimeout(120_000)

const JYT_KEY = "sk-ant-jyt-0000-shared-secret"
const OWN_KEY = "sk-ant-own-1111-partner-secret"
const TODAY = "https://today-model.example.test/v1"

async function createPartner(api: any, tag: string) {
  const unique = `${tag}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const login = { email: `${unique}@medusa-test.com`, password: "supersecret" }
  await api.post("/auth/partner/emailpass/register", login)
  const first = await api.post("/auth/partner/emailpass", login)
  const created = await api.post(
    "/partners",
    { name: `Looms ${unique}`, handle: unique, admin: { email: login.email, first_name: "A", last_name: "B" } },
    { headers: { Authorization: `Bearer ${first.data.token}` } }
  )
  const second = await api.post("/auth/partner/emailpass", login)
  return {
    id: created.data.partner.id as string,
    name: created.data.partner.name as string,
    headers: { headers: { Authorization: `Bearer ${second.data.token}` } },
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Claude for the partner assistant", () => {
    const realFetch = global.fetch
    let admin: any
    let a: Awaited<ReturnType<typeof createPartner>>
    let b: Awaited<ReturnType<typeof createPartner>>
    let claude: ReturnType<typeof fakeClaude>
    let script: FakeStep[]
    let askedToday: number
    /** Tool calls today's model makes, one per request, before it answers. */
    let todayCalls: { name: string; input: any }[]

    const status = (e: any) => {
      if (!e?.response) throw e
      return e.response
    }
    const usage = () => getContainer().resolve(AI_USAGE_MODULE) as any
    const ask = async (p: typeof a, text = "hello") => {
      const r = await api.post(
        "/partners/assistant/chat",
        { id: "chat_1", messages: [{ id: "m1", role: "user", parts: [{ type: "text", text }] }] },
        { ...p.headers, responseType: "text", transformResponse: (x: any) => x }
      )
      const words = String(r.data)
        .split("\n")
        .filter((l) => l.startsWith("data: {"))
        .map((l) => JSON.parse(l.slice(6)))
        .filter((c) => c.type === "text-delta")
        .map((c) => c.delta)
        .join("")
      return { raw: String(r.data), words }
    }
    const calls = (filter: any = {}) => usage().listAiModelCalls(filter, { order: { created_at: "ASC" } })
    /** The row is settled just after the last byte. */
    const settledCalls = async (filter: any = {}) => {
      for (let i = 0; i < 50; i++) {
        const rows = await calls(filter)
        if (rows.length && rows.every((r: any) => r.status !== "reserved")) return rows
        await new Promise((r) => setTimeout(r, 50))
      }
      return calls(filter)
    }
    const switchOn = (p: typeof a, body: any = { enabled: true }) =>
      api.post(`/admin/partners/${p.id}/ai-assistant`, body, admin)
    const platform = (role: string, provider_type: string, extra: any) =>
      api.post(
        "/admin/social-platforms",
        {
          name: `${provider_type} ${role}`, category: "ai", auth_type: "api_key", status: "active",
          api_config: { provider: provider_type, ...extra },
          metadata: { provider_type, role, is_default: true },
        },
        admin
      )

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      admin = await getAuthHeaders(api)
      a = await createPartner(api, "aaa")
      b = await createPartner(api, "bbb")
      clearRestingKeys()
      script = []
      askedToday = 0
      todayCalls = []
      claude = fakeClaude((_b, n) => script[n])
      global.fetch = (async (url: any, init: any) => {
        const to = String(url?.url ?? url)
        if (to.startsWith("https://api.anthropic.com/")) return claude.fetchImpl(url, init)
        if (to.startsWith(TODAY)) {
          askedToday++
          const chunk = (delta: any, finish_reason: any = null) =>
            `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "today", choices: [{ index: 0, delta, finish_reason }] })}\n\n`
          const call = todayCalls[askedToday - 1]
          const said = call
            ? chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${askedToday}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.input) } }] }) + chunk({}, "tool_calls")
            : chunk({ role: "assistant", content: "today's model" }) + chunk({}, "stop")
          return new Response(said + "data: [DONE]\n\n", {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          })
        }
        return realFetch(url, init)
      }) as any
      await platform("ai_partner_assistant", "custom", { api_key: "k-today", base_url: TODAY, default_model: "today" })
      await platform("ai_partner_claude", "anthropic", { api_key: JYT_KEY, default_model: "claude-haiku-5-5" })
    })
    afterEach(() => {
      global.fetch = realFetch
    })

    it("is off for everyone until staff switch it on, for that partner only", async () => {
      expect((await ask(a)).words).toBe("today's model")
      await switchOn(a)
      script = [{ say: "Claude here", usage: { input: 1000, output: 100 } }]
      expect((await ask(a)).words).toBe("Claude here")
      expect((await ask(b)).words).toBe("today's model")
      expect(claude.requests).toHaveLength(1)
      expect(await settledCalls()).toMatchObject([
        { partner_id: a.id, paid_by: "jyt", status: "done", cost_micros: 150, input_tokens: 1000, output_tokens: 100, requests: 1 },
      ])
      await switchOn(a, { enabled: false })
      expect((await ask(a)).words).toBe("today's model")
      expect(claude.requests).toHaveLength(1)
    })

    it("shows the partner who pays and what was used, never JYT's key", async () => {
      await switchOn(a, { enabled: true, limit_usd: 12 })
      script = [{ say: "ok", usage: { input: 100_000, output: 0 } }]
      await ask(a)
      await settledCalls()
      const mine = (await api.get("/partners/providers", a.headers)).data
      expect(mine.ai_assistant).toMatchObject({
        model: "claude-haiku-5-5",
        source: "jyt",
        own: null,
        provided: { enabled: true, limit_usd: 12, questions: 1, cost_usd: 0.01, limit_reached: false },
      })
      const staff = (await api.get(`/admin/partners/${a.id}/ai-assistant`, admin)).data
      const all = (await api.get("/admin/ai/claude", admin)).data
      expect(all.claude).toMatchObject({ key_saved: true, total_usd: 100, partner_usd: 45, used_usd: 0.01, partners: [{ id: a.id, name: a.name }] })
      for (const out of [mine, staff, all]) expect(JSON.stringify(out)).not.toMatch(/sk-ant|shared-secret|ecret/)
      expect((await api.get("/partners/providers", b.headers)).data.ai_assistant).toMatchObject({
        source: "standard",
        provided: { enabled: false, questions: 0 },
      })
    })

    it("a partner cannot switch it on, raise a limit, or reach the staff routes", async () => {
      for (const [path, body] of [
        [`/admin/partners/${a.id}/ai-assistant`, { enabled: true }],
        [`/admin/partners/${a.id}/ai-assistant/key`, { api_key: OWN_KEY }],
        ["/admin/ai/claude", { partner_usd: 2000 }],
      ] as const) {
        expect((await api.post(path, body, a.headers).catch(status)).status).toBe(401)
      }
      // Extra fields on their own routes change nothing.
      await api
        .post("/partners/providers", { category: "ai", provider: "anthropic", api_key: OWN_KEY, enabled: true, metadata: { role: "ai_partner_claude", is_default: true }, limit_usd: 2000 }, a.headers)
        .catch(status)
      await api.post("/partners/update", { metadata: { ai_assistant: { enabled: true } } }, a.headers).catch(status)
      expect(await usage().listAiPartnerAccesses({})).toEqual([])
      expect((await api.get(`/admin/partners/${a.id}/ai-assistant`, admin)).data.ai_assistant.switched_on).toBe(false)
      // And no assistant or MCP tool leads there.
      expect(PARTNER_MCP_TOOLS.filter((t) => t.path.startsWith("/partners/providers"))).toEqual([])
    })

    it("their own key: used first, never limited, and nobody else's", async () => {
      await switchOn(a)
      const saved = await api.post("/partners/providers", { category: "ai", provider: "anthropic", api_key: OWN_KEY }, a.headers)
      expect(saved.data.provider).toMatchObject({ category: "ai", provider: "anthropic", api_key_hint: "…cret" })
      expect(JSON.stringify(saved.data)).not.toContain(OWN_KEY)
      const [row] = await (getContainer().resolve("socials") as any).listSocialPlatforms({ id: saved.data.provider.id })
      expect(JSON.stringify(row)).not.toContain(OWN_KEY)

      await api.post("/admin/ai/claude", { total_usd: 0, partner_usd: 0 }, admin)
      script = [{ say: "own" }]
      expect((await ask(a)).words).toBe("own")
      expect(claude.requests[0].headers["x-api-key"]).toBe(OWN_KEY)
      expect(await settledCalls()).toMatchObject([{ paid_by: "partner", partner_id: a.id }])
      expect((await api.get("/admin/ai/claude", admin)).data.claude.used_usd).toBe(0)

      // B: cannot see it, change it, remove it or use it.
      expect((await api.get("/partners/providers", b.headers)).data.providers).toEqual([])
      expect((await api.post(`/partners/providers/${row.id}`, { status: "inactive" }, b.headers).catch(status)).status).toBe(404)
      expect((await api.delete(`/partners/providers/${row.id}`, b.headers).catch(status)).status).toBe(404)
      expect((await ask(b)).words).toBe("today's model")

      await api.delete(`/partners/providers/${row.id}`, a.headers)
      expect((await ask(a)).words).toBe("today's model") // JYT's limit is 0
      expect(claude.requests).toHaveLength(1)
    })

    it("staff can save and remove the partner's key; a wrong one is refused", async () => {
      const path = `/admin/partners/${a.id}/ai-assistant/key`
      expect((await api.post(path, { api_key: "sk-proj-not-claude" }, admin).catch(status)).status).toBe(400)
      const r = await api.post(path, { api_key: OWN_KEY }, admin)
      expect(r.data.ai_assistant).toMatchObject({ source: "own", own: { provider: { api_key_hint: "…cret" } } })
      expect(JSON.stringify(r.data)).not.toContain(OWN_KEY)
      expect((await api.delete(path, admin)).data.ai_assistant).toMatchObject({ source: "standard", own: null, staff_key_saved: false })
      expect((await api.post("/admin/partners/partner_nope/ai-assistant", { enabled: true }, admin).catch(status)).status).toBe(404)
    })

    it("staff paste a new key: it is the one used, the old one is gone, and the partner's own key is kept", async () => {
      const path = `/admin/partners/${a.id}/ai-assistant/key`
      const socials = getContainer().resolve("socials") as any
      const NEXT_KEY = "sk-ant-test-staff-second-9999"
      const keys = async () => {
        const rows = (await socials.listSocialPlatforms({ category: "ai" }, { take: null })).filter((r: any) => r.metadata?.partner_id === a.id)
        const enc = getContainer().resolve("encryption") as any
        return rows.map((r: any) => enc.decrypt(r.api_config.api_key_encrypted)).sort()
      }
      const keyUsed = async () => {
        script = [...claude.requests.map(() => ({ say: "ok" })), { say: "ok" }]
        await ask(a)
        return claude.requests[claude.requests.length - 1].headers["x-api-key"]
      }

      const PARTNERS = "sk-ant-test-partner-typed-1111"
      await api.post("/partners/providers", { category: "ai", provider: "anthropic", api_key: PARTNERS }, a.headers)
      expect(await keyUsed()).toBe(PARTNERS)

      await api.post(path, { api_key: OWN_KEY }, admin)
      expect(await keyUsed()).toBe(OWN_KEY)
      const r = await api.post(path, { api_key: NEXT_KEY }, admin)
      expect(r.data.ai_assistant).toMatchObject({ source: "own", own: { provider: { api_key_hint: "…9999" } }, staff_key_saved: true })
      expect(await keyUsed()).toBe(NEXT_KEY)
      expect(await keys()).toEqual([PARTNERS, NEXT_KEY].sort())
      // The same key again is not a second one.
      await api.post(path, { api_key: NEXT_KEY }, admin)
      expect(await keys()).toEqual([PARTNERS, NEXT_KEY].sort())

      // Staff remove what staff set; the partner's stays, however often it is asked.
      for (let i = 0; i < 2; i++) {
        expect((await api.delete(path, admin)).data.ai_assistant).toMatchObject({ source: "own", staff_key_saved: false })
      }
      expect(await keys()).toEqual([PARTNERS])
      expect(await keyUsed()).toBe(PARTNERS)

      // Typed over by the partner, it is theirs: the next staff key does not replace it.
      await api.post(path, { api_key: OWN_KEY }, admin)
      const listed = (await api.get("/partners/providers", a.headers)).data.providers.find((p: any) => p.is_default)
      const RETYPED = "sk-ant-test-partner-retyped-2222"
      await api.post(`/partners/providers/${listed.id}`, { api_key: RETYPED }, a.headers)
      await api.post(path, { api_key: NEXT_KEY }, admin)
      expect(await keys()).toEqual([PARTNERS, RETYPED, NEXT_KEY].sort())
    })

    it("a dead key: the partner still gets an answer, staff see why, and it is not tried again at once", async () => {
      await switchOn(a)
      script = [{ status: 400, message: "Your credit balance is too low to access the Anthropic API." }]
      expect((await ask(a)).words).toBe("today's model")
      expect((await ask(a)).words).toBe("today's model")
      expect(claude.requests).toHaveLength(1)
      const staff = (await api.get(`/admin/partners/${a.id}/ai-assistant`, admin)).data.ai_assistant
      expect(staff.problem).toBe("The Claude account has no credit left.")
      expect(staff.provided.cost_usd).toBe(0)
    })

    it("a tool that already ran is never run again when Claude then fails", async () => {
      await switchOn(a)
      script = [{ call: { name: "get_partner_profile", input: {} } }, { status: 400, message: "bad" }]
      const r = await ask(a)
      expect(r.words).toMatch(/I had to stop before finishing/)
      expect(askedToday).toBe(0)
      expect(r.raw.match(/"type":"tool-output-available"/g)).toHaveLength(1)
      expect(await settledCalls()).toMatchObject([{ status: "failed", error_code: "bad_request", requests: 1 }])
    })

    describe("whichever model answers", () => {
      const makeCustomer = async () => {
        // A partner has customers once they have a store.
        await api.post(
          "/partners/stores",
          {
            store: { name: a.name, supported_currencies: [{ currency_code: "inr", is_default: true }] },
            sales_channel: { name: a.name, description: "Default" },
            region: { name: "India", currency_code: "inr", countries: ["in"] },
            location: { name: "Loom shed", address: { address_1: "1 Test Lane", city: "Testpur", postal_code: "110001", country_code: "IN" } },
          },
          a.headers
        )
        const email = `buyer-${Math.random().toString(36).slice(2, 8)}@example.test`
        const made = await api.post("/partners/customers", { email, first_name: "Asha", last_name: "K" }, a.headers)
        return made.data.customer.id as string
      }

      it.each(["today", "claude"])("%s cannot approve its own sensitive call", async (who) => {
        const id = await makeCustomer()
        const call = { name: "delete_customer", input: { id, confirm: true } }
        if (who === "claude") await switchOn(a)
        script = [{ call }, { text: "Please approve it below." }]
        todayCalls = [call]
        const { raw } = await ask(a, "delete that customer")
        expect(raw).toContain('"requires_confirmation":true')
        expect((await api.get(`/partners/customers/${id}`, a.headers)).data.customer.id).toBe(id)
      })

      it("today's model remembers what an earlier step found", async () => {
        const id = await makeCustomer()
        todayCalls = [{ name: "get_customer", input: { id } }]
        await ask(a, "who is my customer")
        const cache = getContainer().resolve("assistant_context_cache") as any
        let rows: any[] = []
        for (let i = 0; i < 40 && !rows.length; i++) {
          rows = await cache.listAssistantContextCaches({ principal_id: a.id })
          if (!rows.length) await new Promise((r) => setTimeout(r, 50))
        }
        expect(JSON.stringify(rows)).toContain(id)
      })

      it("orders of a week: a range as text works, anything else is explained, never a 500", async () => {
        const get = (created_at: string) => api.get("/partners/orders", { ...a.headers, params: { created_at } }).catch(status)
        expect((await get('{"$gte":"2026-12-28","$lt":"2027-01-04"}')).status).toBe(200)
        expect((await get("2026-12-28")).status).toBe(200)
        const bad = await get("this week")
        expect(bad.status).toBe(400)
        expect(bad.data.message).toMatch(/created_at must be a day/)
      })
    })

    describe("the limits", () => {
      const reserve = (p = a) =>
        reserveTurn(getContainer(), { partnerId: p.id, paidBy: "jyt", platformId: null, model: "m", feature: "f" })
      const usd = (turns: number) => (turns * TURN_RESERVE_MICROS) / 1_000_000

      it("twenty questions at once cannot pass a partner limit of three", async () => {
        await switchOn(a, { enabled: true, limit_usd: usd(3) })
        const r = await Promise.all(Array.from({ length: 20 }, () => reserve()))
        expect(r.filter((x) => x.ok)).toHaveLength(3)
        expect(new Set(r.filter((x) => !x.ok).map((x: any) => x.reason))).toEqual(new Set(["partner_limit"]))
      })

      it("nor can two partners together pass the total", async () => {
        await switchOn(a)
        await switchOn(b)
        await api.post("/admin/ai/claude", { total_usd: usd(5) }, admin)
        const r = await Promise.all(Array.from({ length: 20 }, (_, i) => reserve(i % 2 ? a : b)))
        expect(r.filter((x) => x.ok)).toHaveLength(5)
      })

      it("a settled turn frees what it did not use, once", async () => {
        await switchOn(a, { enabled: true, limit_usd: usd(1) })
        const first: any = await reserve()
        expect((await reserve()).ok).toBe(false)
        const real = { calls: [{ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }] }
        expect(await settleTurn(getContainer(), first.id, real)).toBe(true)
        const dear = { calls: [{ input: 90_000, cacheRead: 0, cacheWrite: 0, output: 0 }] }
        expect(await settleTurn(getContainer(), first.id, dear)).toBe(false)
        expect((await calls({ id: first.id }))[0].cost_micros).toBe(0)
        expect((await reserve()).ok).toBe(true)
      })

      it("counts from the billing day, and only JYT's money", async () => {
        await switchOn(a, { enabled: true, limit_usd: usd(1) })
        const today = new Date().getUTCDate()
        await api.post("/admin/ai/claude", { reset_day: today }, admin)
        const old = { partner_id: a.id, model: "m", feature: "f", status: "done", cost_micros: 90_000_000 }
        const [last] = await usage().createAiModelCalls([{ ...old, paid_by: "jyt" }, { ...old, paid_by: "partner" }])
        expect((await reserve()).ok).toBe(false)
        const pg: any = getContainer().resolve("__pg_connection__")
        await pg.raw("update ai_model_call set created_at = now() - interval '2 days' where id = ?", [last.id])
        expect((await reserve()).ok).toBe(true)
      })

      it("warns staff once at 80% and once at the limit, and then answers with today's model", async () => {
        await switchOn(a, { enabled: true, limit_usd: 1 })
        const spend = (cost_micros: number) =>
          usage().createAiModelCalls({ partner_id: a.id, paid_by: "jyt", model: "m", feature: "f", status: "done", cost_micros })
        const notices = async () =>
          (await (getContainer().resolve("notification") as any).listNotifications({ channel: "feed" }))
            .filter((n: any) => n.data?.metadata?.kind === "ai_budget")
            .map((n: any) => [n.data.metadata.scope, n.data.metadata.level])
        await spend(810_000)
        script = [{ say: "one" }, { say: "two" }]
        expect((await ask(a)).words).toBe("one")
        expect((await ask(a)).words).toBe("two")
        await settledCalls()
        await new Promise((r) => setTimeout(r, 200))
        expect(await notices()).toEqual([["partner", "80"]])
        await spend(100_000)
        expect((await ask(a)).words).toBe("today's model")
        expect((await ask(a)).words).toBe("today's model")
        expect((await notices()).sort()).toEqual([["partner", "100"], ["partner", "80"]])
        expect((await api.get("/partners/providers", a.headers)).data.ai_assistant).toMatchObject({
          source: "standard",
          provided: { enabled: true, limit_reached: true },
        })
      })
    })
  })
})
