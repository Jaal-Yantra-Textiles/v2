/**
 * A sensitive action needs a person's yes on the approval card. The chat model
 * must not be able to give it, alone or inside a plan. The model is a stand-in;
 * no request leaves the machine.
 */
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

jest.setTimeout(120_000)

const MODEL = "https://model.example.test/v1"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("an assistant cannot approve its own sensitive action", () => {
    const realFetch = global.fetch
    let admin: any
    let calls: { name: string; input: any }[]
    let asked: number

    const ask = async (path: string, headers: any) =>
      String(
        (
          await api.post(
            path,
            { id: "chat_1", messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "delete it" }] }] },
            { ...headers, responseType: "text", transformResponse: (x: any) => x }
          )
        ).data
      )
    const approve = (path: string, headers: any, name: string, args: any) =>
      api.post(
        path,
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { ...args, confirm: true } } },
        { headers: { ...headers.headers, accept: "application/json, text/event-stream" } }
      )
    const statusOf = (p: Promise<any>) =>
      p.then((r) => r.status, (e) => { if (!e?.response) throw e; return e.response.status })

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      calls = []
      asked = 0
      for (const role of ["ai_admin_assistant", "ai_partner_assistant"]) {
        await api.post(
          "/admin/social-platforms",
          {
            name: role, category: "ai", auth_type: "api_key", status: "active",
            api_config: { provider: "custom", api_key: "k-test", base_url: MODEL, default_model: "stand-in" },
            metadata: { provider_type: "custom", role, is_default: true },
          },
          admin
        )
      }
      global.fetch = (async (url: any, init: any) => {
        if (!String(url?.url ?? url).startsWith(MODEL)) return realFetch(url, init)
        const call = calls[asked++]
        const chunk = (delta: any, finish_reason: any = null) =>
          `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "stand-in", choices: [{ index: 0, delta, finish_reason }] })}\n\n`
        const said = call
          ? chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${asked}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.input) } }] }) + chunk({}, "tool_calls")
          : chunk({ role: "assistant", content: "done" }) + chunk({}, "stop")
        return new Response(said + "data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } })
      }) as any
    })
    afterEach(() => {
      global.fetch = realFetch
    })

    it("admin: the call becomes an approval card, and a person's yes still works", async () => {
      const made = await api.post("/admin/product-categories", { name: `Looms ${Date.now()}` }, admin)
      const id = made.data.product_category.id
      const there = () => statusOf(api.get(`/admin/product-categories/${id}`, admin))

      calls = [{ name: "delete_product_category", input: { id, confirm: true } }]
      expect(await ask("/admin/assistant/chat", admin)).toContain('"requires_confirmation":true')
      expect(asked).toBe(2)
      expect(await there()).toBe(200)

      calls = [{ name: "run_plan", input: { steps: [{ tool: "delete_product_category", args: { id, confirm: true } }] } }]
      asked = 0
      await ask("/admin/assistant/chat", admin)
      expect(asked).toBe(2)
      expect(await there()).toBe(200)

      await approve("/admin/mcp", admin, "delete_product_category", { id })
      expect(await there()).toBe(404)
    })

    it("partner: the call becomes an approval card, and a person's yes still works", async () => {
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const login = { email: `p-${unique}@medusa-test.com`, password: "supersecret" }
      await api.post("/auth/partner/emailpass/register", login)
      const first = await api.post("/auth/partner/emailpass", login)
      await api.post(
        "/partners",
        { name: `Looms ${unique}`, handle: `looms-${unique}`, admin: { email: login.email, first_name: "A", last_name: "B" } },
        { headers: { Authorization: `Bearer ${first.data.token}` } }
      )
      const second = await api.post("/auth/partner/emailpass", login)
      const partner = { headers: { Authorization: `Bearer ${second.data.token}` } }
      // A partner has customers once they have a store.
      await api.post(
        "/partners/stores",
        {
          store: { name: `Looms ${unique}`, supported_currencies: [{ currency_code: "inr", is_default: true }] },
          sales_channel: { name: `Looms ${unique}`, description: "Default" },
          region: { name: "India", currency_code: "inr", countries: ["in"] },
          location: { name: "Loom shed", address: { address_1: "1 Test Lane", city: "Testpur", postal_code: "110001", country_code: "IN" } },
        },
        partner
      )
      const made = await api.post("/partners/customers", { email: `buyer-${unique}@example.test`, first_name: "Asha", last_name: "K" }, partner)
      const id = made.data.customer.id
      const there = () => statusOf(api.get(`/partners/customers/${id}`, partner))

      calls = [{ name: "delete_customer", input: { id, confirm: true } }]
      expect(await ask("/partners/assistant/chat", partner)).toContain('"requires_confirmation":true')
      expect(asked).toBe(2)
      expect(await there()).toBe(200)

      await approve("/partners/mcp", partner, "delete_customer", { id })
      expect(await there()).toBe(404)
    })
  })
})
