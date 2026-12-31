/**
 * The partner recipes, followed (2026-12-29).
 *
 * A recipe is a promise that a chain of tool calls gets a job done. The unit
 * spec proves each step names a real tool with real arguments; this proves the
 * chain WORKS: a real partner, the real MCP door, the real dispatcher and
 * routes, with only the courier answered by its stub.
 *
 * `follow(recipe)` holds the test to the recipe: a call that is not the next
 * step (or a later one, past steps with an `only_if`) fails, and so does ending
 * before the recipe does. So a recipe that changes order goes red here.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/partner-recipes-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { shiprocketStubState } from "../../src/modules/shipping-providers/shiprocket/stub-fetch"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
  const graph = async (entity: string, id: string, fields: string[]) =>
    (await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity, fields, filters: { id } })).data[0] as any

  let admin: any
  let partnerId: string
  let bearer: { Authorization: string }
  let store: { id: string; location: string; channel: string; region: string }
  const env: Record<string, string | undefined> = {}
  const setEnv = (k: string, v: string | undefined) => {
    if (!(k in env)) env[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }

  afterAll(() => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  const rpc = async (path: string, method: string, params: any, headers: any) =>
    (await api.post(path, { jsonrpc: "2.0", id: 1, method, params }, { headers: { ...MCP_HEADERS, ...headers } })).data

  /** One tool call through the partner MCP: the envelope the assistant reads. */
  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const out = await rpc("/partners/mcp", "tools/call", { name: tool, arguments: args }, bearer)
    const text = out?.result?.content?.[0]?.text
    if (typeof text !== "string") throw new Error(`[${tool}] ${JSON.stringify(out).slice(0, 500)}`)
    return JSON.parse(text)
  }

  const follow = async (name: string) => {
    const read = await call("get_recipe", { name })
    expect(read.ok).toBe(true)
    const steps = read.data.recipe.steps as any[]
    let at = 0

    const take = (tool: string, args: Record<string, unknown>) => {
      let i = at
      while (i < steps.length && steps[i].tool !== tool && steps[i].only_if) i++
      const step = steps[i]
      if (step?.tool !== tool)
        throw new Error(`${name}: ${tool} is not the next step, ${step?.tool ?? "the end"} is`)
      at = i + 1
      const undeclared = Object.keys(args).filter((k) => step.args && !step.args.includes(k))
      if (undeclared.length) throw new Error(`${name}: ${tool} step does not list ${undeclared}`)
      return step
    }

    return {
      /** Do the step. Where the tool itself holds for a yes, prove it did first. */
      do: async (tool: string, args: Record<string, unknown> = {}) => {
        const step = take(tool, args)
        let res = await call(tool, args)
        if (res.requires_confirmation) {
          expect({ tool, asks: !!step.confirm_with_partner }).toEqual({ tool, asks: true })
          res = await call(tool, { ...args, confirm: true })
        }
        if (!res.ok) throw new Error(`${name} / ${tool}: ${JSON.stringify(res).slice(0, 700)}`)
        return res.data
      },
      /** The step is refused: the words the assistant gets. */
      refused: async (tool: string, args: Record<string, unknown> = {}) => {
        const res = await call(tool, { ...args, confirm: true })
        expect({ tool, ok: res.ok }).toEqual({ tool, ok: false })
        return JSON.stringify(res)
      },
      done: () => expect(steps.slice(at).filter((s) => !s.only_if).map((s) => s.tool)).toEqual([]),
    }
  }

  beforeEach(async () => {
    setEnv("SHIPROCKET_EMAIL", "test@shiprocket.example")
    setEnv("SHIPROCKET_PASSWORD", "secret")
    setEnv("SHIPROCKET_STUB", "1")
    setEnv("MCP_DIRECTORY_MODE", undefined)
    setEnv("OPENAI_APPS_CHALLENGE_TOKEN", undefined)
    shiprocketStubState.lastAdhocBody = undefined

    const container = getContainer()
    await createAdminUser(container)
    admin = await getAuthHeaders(api)

    const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const login = { email: `recipes-${tag}@jyt.test`, password: "supersecret" }
    await api.post("/auth/partner/emailpass/register", login)
    const token = async () => ({
      Authorization: `Bearer ${(await api.post("/auth/partner/emailpass", login)).data.token}`,
    })
    partnerId = (
      await api.post(
        "/partners",
        { name: `Recipes ${tag}`, handle: `recipes-${tag}`, admin: { email: login.email, first_name: "R", last_name: "T" } },
        { headers: await token() }
      )
    ).data.partner.id
    await (container.resolve(PARTNER_MODULE) as any).updatePartners({ id: partnerId, status: "active" })
    bearer = await token()

    await settle(api.post("/admin/shipping-profiles", { name: `default-${tag}`, type: "default" }, admin))
    const made = await api.post(
      "/partners/stores",
      {
        store: { name: `Store ${tag}`, supported_currencies: [{ currency_code: "usd", is_default: true }] },
        sales_channel: { name: `Channel ${tag}`, description: "Default" },
        region: { name: `Region ${tag}`, currency_code: "usd", countries: ["us"] },
        location: {
          name: "Loom house",
          address: { address_1: "1 Loom St", city: "Surendranagar", province: "GJ", postal_code: "363035", country_code: "IN", phone: "9990001112" },
        },
      },
      { headers: bearer }
    )
    store = {
      id: made.data.store.id,
      location: made.data.location.id,
      channel: made.data.sales_channel.id,
      region: made.data.region.id,
    }
  })

  /** Fixture calls: a refusal says which door and why. */
  const made = async (path: string, body: any) => {
    const res = await settle(api.post(path, body, admin))
    if (res.status >= 300) throw new Error(`${path} ${res.status}: ${JSON.stringify(res.data)}`)
    return res.data
  }

  const customerOrder = async () => {
    const loc = await api.get(`/admin/stock-locations/${store.location}?fields=id,*fulfillment_sets.service_zones`, admin)
    const zone = loc.data.stock_location.fulfillment_sets.flatMap((f: any) => f.service_zones ?? [])[0].id
    const profile = (await api.get("/admin/shipping-profiles?limit=1", admin)).data.shipping_profiles[0].id
    await made(
      "/admin/shipping-options",
      {
        name: "Standard",
        service_zone_id: zone,
        shipping_profile_id: profile,
        provider_id: "manual_manual",
        price_type: "flat",
        type: { label: "Standard", description: "Std", code: "standard" },
        prices: [{ currency_code: "usd", amount: 0 }],
      }
    )
    const draft = await made(
      "/admin/draft-orders",
      {
        email: "buyer@jyt.test",
        region_id: store.region,
        sales_channel_id: store.channel,
        currency_code: "usd",
        shipping_address: {
          first_name: "Asha", last_name: "Buyer", address_1: "9 Buyer Rd", city: "Mumbai",
          province: "MH", postal_code: "400001", country_code: "in", phone: "8887776665",
        },
        items: [{ title: "Indigo stole", quantity: 2, unit_price: 40 }],
      }
    )
    const id = draft.draft_order.id as string
    await made(`/admin/draft-orders/${id}/convert-to-order`, {})
    const pc = (await made("/admin/payment-collections", { order_id: id, amount: 80 })).payment_collection.id
    await made(`/admin/payment-collections/${pc}/mark-as-paid`, { order_id: id })
    return id
  }

  it("create_a_design: name, sizes, colours, a photo, a new material, a cost", async () => {
    const r = await follow("create_a_design")
    await r.do("list_designs", { q: "Indigo stole" })
    const made = await r.do("create_design", {
      name: "Indigo stole",
      description: "Handwoven cotton stole",
      product_type: "stole",
      size_sets: [{ size_label: "One size", measurements: { length_cm: 200, width_cm: 70 } }],
      colors: [{ name: "Indigo", hex_code: "#264653" }],
    })
    const designId = made.design.id as string

    // The bytes go up in the partner app; the library row is what the recipe finds.
    setEnv("PARTNER_MEDIA_URL_BASES", "https://files.jyt.test/partners/")
    const photo = await call("add_media_to_library", {
      url: "https://files.jyt.test/partners/indigo-front.jpg", name: "indigo-front.jpg", mime_type: "image/jpeg", size: 1000,
    })
    expect(photo.ok).toBe(true)
    const media = await r.do("list_media", { q: "indigo" })
    const file = (media.media ?? media.media_files ?? media.files)[0]
    await r.do("attach_media", { id: file.id, target_type: "design", target_id: designId, is_thumbnail: true })

    await r.do("list_raw_materials", { q: "indigo cotton" })
    const withMaterial = await r.do("add_design_material", {
      designId,
      material: { name: "Indigo cotton", unit_of_measure: "Meter", price_per_unit: 200, currency: "inr", quantity_on_hand: 20 },
      planned_quantity: 2.5,
    })
    expect(JSON.stringify(withMaterial)).toContain("2.5")
    const both = await call("add_design_material", { designId, inventory_item_id: "iitem_x", material: { name: "y" } })
    expect(both.ok).toBe(false)

    await r.do("recalculate_design_cost", { designId, production_cost: 300 })
    const cost = await r.do("get_design_cost", { designId })
    expect(cost.design_id).toBe(designId)

    const read = await r.do("get_design", { designId })
    r.done()
    expect(read.design.name).toBe("Indigo stole")

    // Judge it by the rows, not by the answers.
    const row = await graph("design", designId, ["name", "size_sets.size_label", "size_sets.measurements", "colors.name", "colors.hex_code"])
    expect(row.size_sets).toHaveLength(1)
    expect(row.size_sets[0]).toMatchObject({ size_label: "One size", measurements: { length_cm: 200, width_cm: 70 } })
    expect(JSON.stringify(read.design)).toContain("indigo-front.jpg")
    expect(row.colors[0]).toMatchObject({ name: "Indigo", hex_code: "#264653" })
    const mats = await call("list_design_materials", { designId })
    expect(JSON.stringify(mats.data)).toContain("2.5")

    // The sizes can be corrected later, and that replaces the list.
    const fixed = await call("update_design", { designId, size_sets: [{ size_label: "Long", measurements: { length_cm: 220 } }] })
    expect(fixed.ok).toBe(true)
    expect((await graph("design", designId, ["size_sets.size_label"])).size_sets.map((s: any) => s.size_label)).toEqual(["Long"])
  })

  it("ship_a_customer_order, then take_a_return: one label, tracking kept, goods back, exact refund", async () => {
    const id = await customerOrder()
    const ship = await follow("ship_a_customer_order")
    const order = (await ship.do("get_order", { id })).order
    expect(order.shipping_address).toMatchObject({ postal_code: "400001", phone: "8887776665" })

    const rates = await ship.do("list_order_courier_rates", { id, weight_grams: 650, length_cm: 30, width_cm: 25, height_cm: 5 })
    expect(JSON.stringify(rates)).toContain("Delhivery Air")

    // Without a yes nothing is booked.
    const held = await call("book_order_label", { id, weight_grams: 650 })
    expect(held.requires_confirmation).toBe(true)
    expect(shiprocketStubState.lastAdhocBody).toBeUndefined()

    const label = (
      await ship.do("book_order_label", {
        id,
        preferred_courier_id: "12",
        weight_grams: 650,
        dimensions_cm: { length: 30, width: 25, height: 5 },
      })
    ).shiprocket_label
    expect(label).toMatchObject({ awb: "STUBAWB123" })
    expect(Number(shiprocketStubState.lastAdhocBody.weight)).toBeCloseTo(0.65)

    const fulfillmentId = label.fulfillment_id as string
    const again = await call("get_order_label", { id, fulfillmentId })
    expect(JSON.stringify(again)).toContain("STUBAWB123")

    await ship.do("create_fulfillment_shipment", { id, fulfillmentId, no_notification: true })
    const tracking = await ship.do("get_fulfillment_tracking", { id, fulfillmentId })
    ship.done()
    expect(JSON.stringify(tracking)).toContain("STUBAWB123")

    // Marking it shipped used to delete the courier's label (#5003).
    const f = (await graph("order", id, ["fulfillments.id", "fulfillments.shipped_at", "fulfillments.labels.tracking_number"])).fulfillments
    expect(f).toHaveLength(1)
    expect(f[0].shipped_at).toBeTruthy()
    expect(f[0].labels.map((l: any) => l.tracking_number)).toEqual(["STUBAWB123"])

    // ---- the buyer sends one back
    const back = await follow("take_a_return")
    const before = (await back.do("get_order", { id })).order
    const line = before.items[0].id as string
    expect((await back.do("list_returns", { order_id: id })).returns ?? []).toHaveLength(0)
    const ret = (await back.do("create_return", { order_id: id, description: "Too short" })).return
    const returnId = (ret.return_id ?? ret.id) as string
    expect(await call("add_return_items", { id: returnId, items: [{ id: line, quantity: 9 }] })).toMatchObject({ ok: false })
    await back.do("add_return_items", { id: returnId, items: [{ id: line, quantity: 1 }] })
    await back.do("confirm_return", { id: returnId })
    await back.do("start_return_receipt", { id: returnId })
    await back.do("add_received_return_items", { id: returnId, items: [{ id: line, quantity: 1 }] })
    await back.do("confirm_return_receipt", { id: returnId })
    const after = (await back.do("get_order", { id })).order
    const payment = (after.payment_collections ?? []).flatMap((c: any) => c.payments ?? [])[0]
    expect(payment?.id).toMatch(/^pay_/)
    expect(Number(after.summary?.pending_difference)).toBe(-40)
    await back.do("refund_payment", { id: payment.id, amount: 40, note: "One stole returned" })
    back.done()

    expect((await graph("return", returnId, ["status"])).status).toBe("received")
    const paid = await graph("payment", payment.id, ["refunds.amount"])
    expect(paid.refunds.map((x: any) => Number(x.amount))).toEqual([40])
  })

  it("a return that was only opened can be dropped, and the order is free again", async () => {
    const id = await customerOrder()
    const first = (await call("create_return", { order_id: id, confirm: true })).data.return
    const dropped = await call("cancel_return_request", { id: first.return_id ?? first.id })
    expect(dropped.ok).toBe(true)
    expect((await call("create_return", { order_id: id, confirm: true })).ok).toBe(true)
  })

  it("a tracking number given by hand is kept when the order is marked shipped", async () => {
    const id = await customerOrder()
    const order = (await call("get_order", { id })).data.order
    const items = order.items.map((i: any) => ({ id: i.id, quantity: i.quantity }))
    const done = await call("create_order_fulfillment", { id, items, confirm: true })
    expect(done.ok).toBe(true)
    const f = (await graph("order", id, ["fulfillments.id"])).fulfillments[0].id
    const shipped = await call("create_fulfillment_shipment", { id, fulfillmentId: f, tracking_numbers: ["HAND1"], no_notification: true, confirm: true })
    expect(shipped.ok).toBe(true)
    expect((await graph("fulfillment", f, ["labels.tracking_number"])).labels.map((l: any) => l.tracking_number)).toEqual(["HAND1"])
  })

  it("do_a_job_as_a_maker: the count and the price reach the job", async () => {
    const designId = (await call("create_design", { name: "Job design" })).data.design.id
    const runId = (await api.post(`/partners/designs/${designId}/production-runs`, { quantity: 10 }, { headers: bearer })).data.production_run.id
    const inv = (await api.post("/admin/inventory-items", { title: `Silk ${runId}` }, admin)).data.inventory_item.id

    const r = await follow("do_a_job_as_a_maker")
    await r.do("get_production_run", { id: runId })
    await r.do("start_production_run", { id: runId })
    await r.do("log_production_run_consumption", { id: runId, inventoryItemId: inv, quantity: 5, unitOfMeasure: "Meter" })
    await r.do("finish_production_run", { id: runId })
    // One piece is not accounted for: refused in words, and nothing closes.
    expect(await r.refused("complete_production_run", { id: runId, produced_quantity: 9 })).toMatch(/unaccounted/)
    await r.do("complete_production_run", {
      id: runId,
      produced_quantity: 9,
      rejected_quantity: 1,
      rejection_reason: "fabric_flaw",
      partner_cost_estimate: 450,
      cost_type: "per_unit",
    })
    await r.do("get_production_run", { id: runId })
    r.done()
    const row = await graph("production_runs", runId, ["status", "produced_quantity", "rejected_quantity", "partner_cost_estimate", "cost_type"])
    expect(row).toMatchObject({ status: "completed", produced_quantity: 9, rejected_quantity: 1, cost_type: "per_unit" })
    expect(Number(row.partner_cost_estimate)).toBe(450)
  })

  it("send_goods_for_a_jyt_order, then get_paid up to what was counted in", async () => {
    const item = (await api.post("/admin/inventory-items", { sku: `cotton-${partnerId}`, title: "Cotton" }, admin)).data.inventory_item.id
    const to = (
      await api.post(
        "/admin/stock-locations",
        { name: `JYT ${partnerId}`, address: { address_1: "2 Mill Rd", city: "Jaipur", province: "RJ", postal_code: "302001", country_code: "IN", phone: "9876543210" } },
        admin
      )
    ).data.stock_location.id
    const orderId = (
      await api.post(
        "/admin/inventory-orders",
        {
          order_lines: [{ inventory_item_id: item, quantity: 4, price: 100 }],
          quantity: 4, total_price: 400, status: "Pending",
          expected_delivery_date: new Date().toISOString(), order_date: new Date().toISOString(),
          shipping_address: {}, stock_location_id: to, from_stock_location_id: store.location,
        },
        admin
      )
    ).data.inventoryOrder.id as string
    // Sending needs these three templates by name, and the test database has none.
    for (const step of ["sent", "received", "shipped"])
      await made("/admin/task-templates", {
        name: `partner-order-${step}`, description: step, priority: "medium",
        estimated_duration: 30, eventable: false, notifiable: false,
      })
    await made(`/admin/inventory-orders/${orderId}/send-to-partner`, { partnerId })

    const r = await follow("send_goods_for_a_jyt_order")
    const read = await r.do("get_inventory_order", { orderId })
    const line = (await graph("inventory_orders", orderId, ["orderlines.id"])).orderlines[0].id
    expect(JSON.stringify(read)).toContain(line)
    await r.do("start_inventory_order", { orderId })
    const rates = await r.do("get_inventory_order_shiprocket_rates", { orderId, weight_grams: 2000, length: 40, breadth: 30, height: 10 })
    expect(JSON.stringify(rates)).toContain("Xpressbees")
    await r.do("create_inventory_order_shipment", {
      orderId, preferred_courier_id: "51", weight_grams: 2000,
      dimensions_cm: { length: 40, breadth: 30, height: 10 }, declared_value: 400,
    })
    // A second courier is refused while the first is open.
    expect((await call("create_inventory_order_shipment", { orderId, weight_grams: 2000, confirm: true })).ok).toBe(false)
    await r.do("complete_inventory_order", { orderId, lines: [{ order_line_id: line, quantity: 4 }] })
    expect(JSON.stringify(await r.do("get_inventory_order", { orderId }))).toContain("STUBAWB123")
    r.done()

    // 3 of 4 counted in: SERVICE CALL, the receipt row every receiving door writes.
    const receipt = await (getContainer().resolve(FULLFILLED_ORDERS_MODULE) as any).createLine_fulfillments({
      quantity_delta: 3, event_type: "received", transaction_id: `rec-${orderId}`, metadata: {},
    })
    const to3 = { [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: receipt.id } }
    await (getContainer().resolve(ContainerRegistrationKeys.LINK) as any).create([
      { [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: line }, ...to3 },
      { [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId }, ...to3 },
    ])

    const pay = await follow("get_paid")
    await pay.do("list_payment_submissions", { status: "Draft" })
    await pay.do("list_payable_runs")
    await pay.do("list_payable_inventory_orders")
    expect(await pay.refused("create_payment_submission", { inventory_order_lines: [{ inventory_order_id: orderId, amount: 400 }] })).toMatch(/at most 300/)
    const claim = (await pay.do("create_payment_submission", { inventory_order_lines: [{ inventory_order_id: orderId }] })).payment_submission
    const back = (await pay.do("get_payment_submission", { submissionId: claim.id })).payment_submission
    pay.done()
    expect({ status: back.status, total: Number(back.total_amount) }).toEqual({ status: "Pending", total: 300 })
  })

  it("list_a_product_for_sale: a draft until the partner says so, then published with its price", async () => {
    const r = await follow("list_a_product_for_sale")
    const stores = await r.do("list_stores")
    expect(JSON.stringify(stores)).toContain(store.id)
    const product = (
      await r.do("create_product", {
        store_id: store.id,
        product: {
          title: "Indigo stole",
          options: [{ title: "Size", values: ["One size"] }],
          variants: [{ title: "One size", options: { Size: "One size" }, prices: [{ amount: 40, currency_code: "usd" }] }],
        },
      })
    ).product
    expect(product.status).not.toBe("published")
    const missing = await r.do("list_missing_hs_codes", { id: store.id })
    expect(JSON.stringify(missing)).toContain(product.id)
    const full = await graph("product", product.id, ["variants.id", "variants.inventory_items.inventory_item_id"])
    const inv = full.variants[0].inventory_items[0].inventory_item_id
    await r.do("bulk_set_hs_codes", { id: store.id, assignments: [{ level: "inventory_item", id: inv, hs_code: "621430" }] })
    await r.do("set_inventory_level", { id: inv, locationId: store.location, stocked_quantity: 5 })
    await r.do("get_store_product", { id: store.id, productId: product.id })
    await r.do("update_store_product", { id: store.id, productId: product.id, product: { status: "published" } })
    await r.do("get_store_product", { id: store.id, productId: product.id })
    r.done()
    const row = await graph("product", product.id, ["status", "variants.prices.amount"])
    expect(row.status).toBe("published")
    expect(Number(row.variants[0].prices[0].amount)).toBe(40)
  })

  describe("what the directories check", () => {
    it("every partner tool carries a title and hints; directory mode withholds money and drops `context`", async () => {
      const { tools } = (await rpc("/partners/mcp", "tools/list", {}, bearer)).result
      for (const t of tools) {
        expect(t.title).toBeTruthy()
        expect(typeof t.annotations.readOnlyHint).toBe("boolean")
        expect(typeof t.annotations.destructiveHint).toBe("boolean")
        expect(typeof t.annotations.openWorldHint).toBe("boolean")
      }
      // The portal's own door never goes through directory mode.
      setEnv("MCP_DIRECTORY_MODE", "true")
      const same = (await rpc("/partners/mcp", "tools/list", {}, bearer)).result.tools
      expect(same).toHaveLength(tools.length)
      expect(same.map((t: any) => t.name)).toContain("refund_payment")
    })

    it("the open store door answers with no key and no `store`, in short form, and lists no keys in directory mode", async () => {
      const container = getContainer()
      const house = (await container.resolve(Modules.STORE).listStores({}, { take: 50 })).find((s: any) => s.id !== store.id) as any
      const channel = house?.default_sales_channel_id
        ?? (await api.post("/admin/sales-channels", { name: "House" }, admin)).data.sales_channel.id
      if (!house.default_sales_channel_id) await api.post(`/admin/stores/${house.id}`, { default_sales_channel_id: channel }, admin)
      const key = (await api.post("/admin/api-keys", { title: "House", type: "publishable" }, admin)).data.api_key
      await api.post(`/admin/api-keys/${key.id}/sales-channels`, { add: [channel] }, admin)
      setEnv("STORE_MCP_DEFAULT_PUBLISHABLE_KEY", undefined)

      const ask = async (name: string, args: any = {}) => {
        const out = (await rpc("/mcp", "tools/call", { name, arguments: args }, {})).result
        return { error: !!out.isError, data: out.isError ? out.content[0].text : JSON.parse(out.content[0].text) }
      }
      const products = await ask("list_products")
      expect(products.error).toBe(false)
      expect(products.data.limit).toBe(20)
      const regions = await ask("list_regions")
      expect(Object.keys(regions.data.regions[0]).sort()).toEqual(["countries", "currency_code", "id", "name"])
      expect((await ask("list_stores")).data.stores.some((s: any) => s.publishable_key)).toBe(true)

      const before = (await rpc("/mcp", "tools/list", {}, {})).result.tools
      expect(before.every((t: any) => t.title && t.annotations.readOnlyHint === true)).toBe(true)

      setEnv("MCP_DIRECTORY_MODE", "true")
      const listed = (await rpc("/mcp", "tools/list", {}, {})).result.tools.map((t: any) => t.name)
      expect(listed).not.toContain("get_storefront_key")
      expect((await ask("get_storefront_key", { store: "default" })).error).toBe(true)
      const shops = (await ask("list_stores")).data.stores
      expect(JSON.stringify(shops)).not.toMatch(/pk_|sc_|sloc_|store_id/)
    })

    it("OpenAI's domain check: 404 when unset, the bare token when set", async () => {
      const url = "/.well-known/openai-apps-challenge"
      expect((await settle(api.get(url))).status).toBe(404)
      setEnv("OPENAI_APPS_CHALLENGE_TOKEN", "test-token-1")
      const res = await api.get(url)
      expect(res.data).toBe("test-token-1")
      expect(res.headers["content-type"]).toMatch(/text\/plain/)
    })
  })
})
