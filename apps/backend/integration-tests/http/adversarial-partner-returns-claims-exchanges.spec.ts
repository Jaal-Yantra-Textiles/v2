import { Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { actionId, makeSeller, Seller, settle, stagedActions } from "./partner-api-parity/_seller"

jest.setTimeout(300 * 1000)

type Attempt = [name: string, call: () => Promise<any>]

const refusedAll = async (attempts: Attempt[], status: number) => {
  const got: Array<[string, number]> = []
  for (const [name, call] of attempts) got.push([name, (await call()).status])
  expect(got).toEqual(attempts.map(([name]) => [name, status]))
}

/**
 * Tries to break returns, claims, exchanges, reservations and stock lookups:
 * another shop's id at every position (path, body, nested, query), numbers
 * below zero, more pieces than were sold, and steps out of order. The victim's
 * order is read back after each round.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("adversarial: partner returns, claims and exchanges", () => {
    let admin: Record<string, any>
    let me: Seller
    let other: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      me = await makeSeller(api, admin, "me")
      other = await makeSeller(api, admin, "ot")
    })

    const post = (path: string, body: any = {}, who = me) => settle(api.post(`/partners${path}`, body, who.auth))
    const del = (path: string, who = me) => settle(api.delete(`/partners${path}`, who.auth))
    const get = (path: string, who = me) => settle(api.get(`/partners${path}`, who.auth))
    /** What an order is worth and which open change it has: unchanged after an attack. */
    const snapshot = async (id: string) => {
      const o = (await api.get(`/admin/orders/${id}?fields=id,total,*summary,*items.detail`, admin)).data.order
      const pv = (await api.get(`/admin/orders/${id}/preview`, admin)).data.order
      return {
        total: Number(o.total),
        pending: Number(o.summary.pending_difference),
        staged: stagedActions(pv).map((a: any) => [a.action, Number(a.details?.quantity ?? a.amount ?? 0)]),
      }
    }
    const open = async (kind: "returns" | "claims" | "exchanges", who: Seller) => {
      const o = await who.makeDelivered()
      const key = kind.slice(0, -1)
      const r = await post(`/${kind}`, { order_id: o.id, ...(kind === "claims" ? { type: "replace" } : {}) }, who)
      expect(r.status).toBe(200)
      return { ...o, rma: r.data[key].id as string }
    }

    it("another shop's return, claim and exchange are missing on every route, and unchanged", async () => {
      const ret = await open("returns", other)
      const ra = (await post(`/returns/${ret.rma}/items`, { items: [{ id: ret.line, quantity: 1 }] }, other)).data.order_preview
      const claim = await open("claims", other)
      const ca = (await post(`/claims/${claim.rma}/claim-items`, { items: [{ id: claim.line, quantity: 1 }] }, other)).data.order_preview
      const exch = await open("exchanges", other)
      const xa = (await post(`/exchanges/${exch.rma}/inbound-items`, { items: [{ id: exch.line, quantity: 1 }] }, other)).data.order_preview
      const [act, cact, xact] = [actionId(ra, "RETURN_ITEM"), actionId(ca, "WRITE_OFF_ITEM"), actionId(xa, "RETURN_ITEM")]
      const before = await Promise.all([ret, claim, exch].map((o) => snapshot(o.id)))

      const items = { items: [{ id: ret.line, quantity: 1 }] }
      const added = { items: [{ variant_id: other.variantId, quantity: 1 }] }
      const ship = { shipping_option_id: other.optionId }
      const R = `/returns/${ret.rma}`
      const C = `/claims/${claim.rma}`
      const X = `/exchanges/${exch.rma}`
      await refusedAll(
        [
          ["open a return", () => post("/returns", { order_id: ret.id })],
          ["open a claim", () => post("/claims", { order_id: ret.id, type: "refund" })],
          ["open an exchange", () => post("/exchanges", { order_id: ret.id })],
          ["read return", () => get(R)],
          ["update return", () => post(R, { location_id: me.locationId })],
          ["return items", () => post(`${R}/items`, items)],
          ["change return item", () => post(`${R}/items/${act}`, { quantity: 2 })],
          ["drop return item", () => del(`${R}/items/${act}`)],
          ["return shipping", () => post(`${R}/shipping`, ship)],
          ["change return shipping", () => post(`${R}/shipping/${act}`, { custom_amount: 1 })],
          ["drop return shipping", () => del(`${R}/shipping/${act}`)],
          ["confirm return", () => post(`${R}/confirm`)],
          ["request return", () => post(`${R}/request`)],
          ["discard return", () => post(`${R}/request/cancel`)],
          ["cancel return", () => post(`${R}/cancel`)],
          ["receive", () => post(`${R}/receive`)],
          ["receive items", () => post(`${R}/receive-items`, items)],
          ["change received", () => post(`${R}/receive-items/${act}`, { quantity: 1 })],
          ["drop received", () => del(`${R}/receive-items/${act}`)],
          ["dismiss items", () => post(`${R}/dismiss-items`, items)],
          ["change dismissed", () => post(`${R}/dismiss-items/${act}`, { quantity: 1 })],
          ["drop dismissed", () => del(`${R}/dismiss-items/${act}`)],
          ["confirm receive", () => post(`${R}/receive/confirm`)],
          ["discard receive", () => post(`${R}/receive/cancel`)],
          ["read claim", () => get(C)],
          ["claim items", () => post(`${C}/claim-items`, items)],
          ["change claim item", () => post(`${C}/claim-items/${cact}`, { quantity: 2 })],
          ["drop claim item", () => del(`${C}/claim-items/${cact}`)],
          ["claim inbound", () => post(`${C}/inbound-items`, items)],
          ["claim inbound shipping", () => post(`${C}/inbound-shipping`, ship)],
          ["claim outbound", () => post(`${C}/outbound-items`, added)],
          ["claim outbound shipping", () => post(`${C}/outbound-shipping`, ship)],
          ["confirm claim", () => post(`${C}/request`)],
          ["discard claim", () => post(`${C}/request/cancel`)],
          ["cancel claim", () => post(`${C}/cancel`)],
          ["read exchange", () => get(X)],
          ["exchange inbound", () => post(`${X}/inbound-items`, items)],
          ["change exchange inbound", () => post(`${X}/inbound-items/${xact}`, { quantity: 2 })],
          ["drop exchange inbound", () => del(`${X}/inbound-items/${xact}`)],
          ["exchange inbound shipping", () => post(`${X}/inbound-shipping`, ship)],
          ["exchange outbound", () => post(`${X}/outbound-items`, added)],
          ["exchange outbound shipping", () => post(`${X}/outbound-shipping`, ship)],
          ["confirm exchange", () => post(`${X}/request`)],
          ["discard exchange", () => post(`${X}/request/cancel`)],
          ["cancel exchange", () => post(`${X}/cancel`)],
        ],
        404
      )
      expect(await Promise.all([ret, claim, exch].map((o) => snapshot(o.id)))).toEqual(before)
      for (const kind of ["returns", "claims", "exchanges"]) {
        for (const qs of ["", `?order_id=${ret.id}&order_id=${claim.id}`, `?id=${ret.rma}`]) {
          const r = await get(`/${kind}${qs}`)
          expect([kind, qs, r.data[kind]]).toEqual([kind, qs, []])
        }
      }
    })

    it("foreign ids inside the partner's own claim, exchange and return are refused", async () => {
      const mine = { r: await open("returns", me), c: await open("claims", me), x: await open("exchanges", me) }
      const sibling = await me.makeDelivered() // my own, but another order
      const theirs = await other.makeDelivered()
      const before = await Promise.all(Object.values(mine).map((o) => snapshot(o.id)))
      const line = (id: string) => ({ items: [{ id, quantity: 1 }] })
      const attempts: Attempt[] = [
        ["return opened at their location", () => post("/returns", { order_id: sibling.id, location_id: other.locationId })],
        ["return moved to their location", () => post(`/returns/${mine.r.rma}`, { location_id: other.locationId })],
        ["their shipping on a return", () => post(`/returns/${mine.r.rma}/shipping`, { shipping_option_id: other.optionId })],
      ]
      for (const [whose, id] of [["their line", theirs.line], ["my other order's line", sibling.line], ["no line", "ordli_none"]]) {
        attempts.push(
          [`return: ${whose}`, () => post(`/returns/${mine.r.rma}/items`, { items: [{ id: mine.r.line, quantity: 1 }, { id, quantity: 1 }] })],
          [`claim: ${whose}`, () => post(`/claims/${mine.c.rma}/claim-items`, line(id))],
          [`claim inbound: ${whose}`, () => post(`/claims/${mine.c.rma}/inbound-items`, line(id))],
          [`exchange inbound: ${whose}`, () => post(`/exchanges/${mine.x.rma}/inbound-items`, line(id))]
        )
      }
      for (const [kind, id, own] of [["claims", mine.c.rma, mine.c.line], ["exchanges", mine.x.rma, mine.x.line]]) {
        attempts.push(
          [`${kind}: inbound to their location`, () => post(`/${kind}/${id}/inbound-items`, { ...line(own), location_id: other.locationId })],
          [`${kind}: their variant`, () => post(`/${kind}/${id}/outbound-items`, { items: [{ variant_id: other.variantId, quantity: 1 }] })],
          [`${kind}: their inbound shipping`, () => post(`/${kind}/${id}/inbound-shipping`, { shipping_option_id: other.optionId })],
          [`${kind}: their outbound shipping`, () => post(`/${kind}/${id}/outbound-shipping`, { shipping_option_id: other.optionId })]
        )
      }
      await refusedAll(attempts, 404)
      expect(await Promise.all(Object.values(mine).map((o) => snapshot(o.id)))).toEqual(before)
    })

    it("an action id from another order's open claim is refused, theirs or my own", async () => {
      const mine = await open("claims", me)
      const sibling = await open("claims", me)
      const theirs = await open("claims", other)
      const stage = async (c: any, who: Seller) =>
        actionId((await post(`/claims/${c.rma}/claim-items`, { items: [{ id: c.line, quantity: 1 }] }, who)).data.order_preview, "WRITE_OFF_ITEM")
      await stage(mine, me)
      const [mySibling, foreign] = [await stage(sibling, me), await stage(theirs, other)]
      const before = await Promise.all([mine, sibling, theirs].map((o) => snapshot(o.id)))
      await refusedAll(
        [mySibling, foreign].flatMap((a) =>
          ["claim-items", "inbound-items", "outbound-items"].flatMap((seg): Attempt[] => [
            [`change ${seg}`, () => post(`/claims/${mine.rma}/${seg}/${a}`, { quantity: 2 })],
            [`drop ${seg}`, () => del(`/claims/${mine.rma}/${seg}/${a}`)],
          ])
        ),
        404
      )
      expect(await Promise.all([mine, sibling, theirs].map((o) => snapshot(o.id)))).toEqual(before)
    })

    it("an id in the body never replaces the one in the path", async () => {
      const mine = await open("claims", me)
      const theirs = await open("claims", other)
      const ret = await open("returns", me)
      const theirRet = await open("returns", other)
      const before = await Promise.all([theirs, theirRet].map((o) => snapshot(o.id)))
      const ids = { claim_id: theirs.rma, return_id: theirRet.rma, exchange_id: theirs.rma, order_id: theirs.id, id: theirRet.rma }
      await post(`/claims/${mine.rma}/claim-items`, { ...ids, items: [{ id: mine.line, quantity: 1 }] })
      await post(`/claims/${mine.rma}/outbound-shipping`, { ...ids, shipping_option_id: me.optionId })
      await post(`/claims/${mine.rma}/request`, ids)
      await post(`/claims/${mine.rma}/cancel`, ids)
      await post(`/returns/${ret.rma}/items`, { ...ids, items: [{ id: ret.line, quantity: 1 }] })
      await post(`/returns/${ret.rma}/shipping`, { ...ids, shipping_option_id: me.optionId })
      await post(`/returns/${ret.rma}/receive`, ids)
      await post(`/returns/${ret.rma}/cancel`, ids)
      expect(await Promise.all([theirs, theirRet].map((o) => snapshot(o.id)))).toEqual(before)
      for (const [kind, id] of [["claims", theirs.rma], ["returns", theirRet.rma]]) {
        expect((await get(`/${kind}/${id}`, other)).data[kind.slice(0, -1)].canceled_at ?? null).toBeNull()
      }
    })

    it("nothing may be negative, zero, or more than was sold", async () => {
      const r = await open("returns", me)
      const x = await open("exchanges", me)
      const before = await Promise.all([r, x].map((o) => snapshot(o.id)))
      const attempts: Attempt[] = []
      for (const quantity of [-1, 0, 3]) {
        attempts.push(
          [`return ${quantity}`, () => post(`/returns/${r.rma}/items`, { items: [{ id: r.line, quantity }] })],
          [`exchange back ${quantity}`, () => post(`/exchanges/${x.rma}/inbound-items`, { items: [{ id: x.line, quantity }] })]
        )
      }
      for (const quantity of [-1, 0]) {
        attempts.push([`exchange out ${quantity}`, () => post(`/exchanges/${x.rma}/outbound-items`, { items: [{ variant_id: me.variantId, quantity }] })])
      }
      attempts.push(
        ["negative price", () => post(`/exchanges/${x.rma}/outbound-items`, { items: [{ variant_id: me.variantId, quantity: 1, unit_price: -500 }] })],
        ["negative return shipping", () => post(`/returns/${r.rma}/shipping`, { shipping_option_id: me.optionId, custom_amount: -50 })],
        ["negative exchange shipping", () => post(`/exchanges/${x.rma}/outbound-shipping`, { shipping_option_id: me.optionId, custom_amount: -50 })]
      )
      await refusedAll(attempts, 400)
      expect(await Promise.all([r, x].map((o) => snapshot(o.id)))).toEqual(before)
    })

    it("counting in more than is coming back is refused, and counting twice stocks once", async () => {
      const r = await open("returns", me)
      await post(`/returns/${r.rma}/items`, { items: [{ id: r.line, quantity: 1 }] })
      expect((await post(`/returns/${r.rma}/confirm`)).status).toBe(200)
      const stock = async () => {
        const v = (await get(`/stores/${me.storeId}/product-variants?id[0]=${me.variantId}&fields=*inventory.location_levels`)).data.variants[0]
        return Number(v.inventory[0].location_levels[0].stocked_quantity)
      }
      const start = await stock()
      await post(`/returns/${r.rma}/receive`)
      expect((await post(`/returns/${r.rma}/receive-items`, { items: [{ id: r.line, quantity: 2 }] })).status).toBe(400)
      expect((await post(`/returns/${r.rma}/receive-items`, { items: [{ id: r.line, quantity: 1 }] })).status).toBe(200)
      // Not confirmed yet: nothing is in stock and the order is worth the same.
      expect([await stock(), (await snapshot(r.id)).total]).toEqual([start, 2000])

      // Nobody said where it came back to: a reason, not a crash, and nothing counted.
      const nowhere = await post(`/returns/${r.rma}/receive/confirm`)
      expect([nowhere.status, nowhere.data.message]).toEqual([400, expect.stringContaining("Choose which location")])
      expect((await post(`/returns/${r.rma}`, { location_id: other.locationId })).status).toBe(404)
      expect((await post(`/returns/${r.rma}`, { location_id: me.locationId })).status).toBe(200)

      const answers = [await post(`/returns/${r.rma}/receive/confirm`), await post(`/returns/${r.rma}/receive/confirm`)]
      expect(answers[0].status).toBe(200)
      expect(answers[1].status).toBeGreaterThanOrEqual(400)
      expect(await stock()).toBe(start + 1)
      const o = (await api.get(`/admin/orders/${r.id}?fields=total,*summary`, admin)).data.order
      // Paid 2000 for what is now 1000: owed back, and nothing refunded by itself.
      expect([Number(o.total), Number(o.summary.pending_difference), Number(o.summary.refunded_total)]).toEqual([1000, -1000, 0])
    })

    it("cancel midway puts the order back; confirming twice applies once", async () => {
      const x = await open("exchanges", me)
      const start = 2000
      await post(`/exchanges/${x.rma}/inbound-items`, { items: [{ id: x.line, quantity: 1 }] })
      await post(`/exchanges/${x.rma}/outbound-items`, { items: [{ variant_id: me.variantId, quantity: 2 }] })
      expect((await post(`/exchanges/${x.rma}/request/cancel`)).status).toBe(200)
      expect(await snapshot(x.id)).toEqual({ total: start, pending: 0, staged: [] })
      expect((await post(`/exchanges/${x.rma}/request`)).status).toBeGreaterThanOrEqual(400)

      const again = (await post("/exchanges", { order_id: x.id })).data.exchange.id
      await post(`/exchanges/${again}/inbound-items`, { items: [{ id: x.line, quantity: 1 }] })
      await post(`/exchanges/${again}/outbound-items`, { items: [{ variant_id: me.variantId, quantity: 2 }] })
      expect((await post(`/exchanges/${again}/request`)).status).toBe(200)
      const once = await snapshot(x.id)
      expect(once.pending).toBe(1000)
      expect((await post(`/exchanges/${again}/request`)).status).toBeGreaterThanOrEqual(400)
      expect(await snapshot(x.id)).toEqual(once)
    })

    it("?fields= cannot walk from a claim into other records", async () => {
      const c = await open("claims", me)
      const r = await get(`/claims/${c.rma}?fields=id,order.*,order.customer.*,order.payment_collections.*,return.order.*`)
      expect(JSON.stringify(r.data)).not.toMatch(/payment_collections|"customer"|"email"/)
    })

    it("stock and reservations: only the shop's own places, items and lines", async () => {
      const mine = await me.makeOrder()
      const theirs = await other.makeOrder()
      const lineOf = async (id: string) => (await api.get(`/admin/orders/${id}`, admin)).data.order.items[0].id
      const [myLine, theirLine] = [await lineOf(mine), await lineOf(theirs)]

      // Another shop's variant is not in my list, and a shared item shows only my shelves.
      expect((await get(`/stores/${me.storeId}/product-variants?id[0]=${other.variantId}&fields=*inventory.location_levels`)).data.variants).toEqual([])
      const variant = (await get(`/stores/${me.storeId}/product-variants?id[0]=${me.variantId}&fields=*inventory.location_levels`)).data.variants[0]
      const item = variant.inventory[0].id
      await (getContainer().resolve(Modules.INVENTORY) as any).createInventoryLevels([
        { inventory_item_id: item, location_id: other.locationId, stocked_quantity: 7 },
      ])
      const again = (await get(`/stores/${me.storeId}/product-variants?id[0]=${me.variantId}&fields=*inventory.location_levels`)).data.variants[0]
      expect(again.inventory[0].location_levels.map((l: any) => l.location_id)).toEqual([me.locationId])

      const held = (await get(`/reservations?line_item_id=${theirLine}`)).data
      expect(held.reservations).toEqual([])
      const body = { inventory_item_id: item, location_id: me.locationId, quantity: 1 }
      await refusedAll(
        [
          ["their line", () => post("/reservations", { ...body, line_item_id: theirLine })],
          ["their shelf", () => post("/reservations", { ...body, line_item_id: myLine, location_id: other.locationId })],
        ],
        404
      )
      const own = await post("/reservations", { ...body, line_item_id: myLine })
      expect(own.data.reservation).toMatchObject({ line_item_id: myLine, location_id: me.locationId })
    })

    it("an order sold on a deposit refuses claims and exchanges with one plain reason", async () => {
      const o = await me.makeDelivered()
      const schedules: any = getContainer().resolve("payment_schedule")
      await schedules.createPaymentSchedules({
        order_id: o.id, source_type: "manual", currency_code: "inr", total_due: 2000,
        deposit_pct: 50, deposit_amount: 1000, deposit_status: "paid", balance_amount: 1000,
        balance_status: "not_due", rail: "payu", balance_trigger: "manual",
      })
      for (const [kind, extra] of [["claims", { type: "refund" }], ["exchanges", {}]] as const) {
        const r = await post(`/${kind}`, { order_id: o.id, ...extra })
        expect([r.status, r.data.message]).toEqual([400, expect.stringMatching(/^[^\n]*deposit[^\n]*$/)])
      }
      expect((await get(`/claims?order_id=${o.id}`)).data.count).toBe(0)
    })

    it("nobody signed in gets nothing", async () => {
      for (const p of ["/returns", "/claims", "/exchanges"]) {
        expect((await settle(api.get(`/partners${p}`))).status).toBe(401)
        expect((await settle(api.post(`/partners${p}/x/request`, {}))).status).toBe(401)
      }
    })
  })
})
