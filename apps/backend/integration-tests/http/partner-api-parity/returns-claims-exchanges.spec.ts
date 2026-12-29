import { getSharedTestEnv, setupSharedTestSuite } from "../shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../../helpers/create-admin-user"
import { assertEnvelopeShape, assertResourceShape } from "./_helpers"
import { actionId, makeSeller, Seller, settle, stagedActions } from "./_seller"

jest.setTimeout(240 * 1000)

/**
 * The same return, claim and exchange made twice: once through admin's routes,
 * once through the partner's. The partner paths have their own names (the
 * phone apps use them); verb, body, answer and errors are admin's.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner ↔ Admin parity: returns, claims and exchanges", () => {
    let admin: Record<string, any>
    let seller: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seller = await makeSeller(api, admin, "rma")
    })

    const same = (a: any, p: any) => {
      expect([p.config.url, p.status]).toEqual([p.config.url, a.status])
      assertEnvelopeShape(a.data, p.data)
      for (const key of Object.keys(a.data)) {
        if (a.data[key] && typeof a.data[key] === "object") assertResourceShape(a.data[key], p.data[key], { context: key })
      }
      if (a.data.order_preview) {
        const staged = (r: any) => stagedActions(r.data.order_preview).map((x: any) => x.action).sort()
        expect(staged(p)).toEqual(staged(a))
        expect(Number(p.data.order_preview.total)).toBeCloseTo(Number(a.data.order_preview.total), 2)
      }
      return [a.data, p.data]
    }
    /** Both sides of one step. `body` gets the order it is for. */
    const both = async (a: string, p: string, bodyA: any = {}, bodyP: any = bodyA) =>
      same(await api.post(`/admin${a}`, bodyA, admin), await api.post(`/partners${p}`, bodyP, seller.auth))
    const money = async (id: string) => {
      const o = (await api.get(`/admin/orders/${id}?fields=id,total,*summary`, admin)).data.order
      return [Number(o.total), Number(o.summary.paid_total), Number(o.summary.pending_difference), Number(o.summary.refunded_total ?? 0)]
    }

    it("a return, from asking for it to counting it in", async () => {
      const [oa, op] = [await seller.makeDelivered(), await seller.makeDelivered()]
      const [a0, p0] = await both("/returns", "/returns", { order_id: oa.id, location_id: seller.locationId }, { order_id: op.id, location_id: seller.locationId })
      const [ra, rp] = [a0.return.id, p0.return.id]
      const items = (line: string, quantity: number) => ({ items: [{ id: line, quantity }] })
      const [ia, ip] = await both(`/returns/${ra}/request-items`, `/returns/${rp}/items`, items(oa.line, 1), items(op.line, 1))
      const act = (d: any, k: string) => actionId(d.order_preview, k)
      await both(`/returns/${ra}/request-items/${act(ia, "RETURN_ITEM")}`, `/returns/${rp}/items/${act(ip, "RETURN_ITEM")}`, { quantity: 2 })
      const ship = { shipping_option_id: seller.optionId, custom_amount: 40 }
      const [sa, sp] = await both(`/returns/${ra}/shipping-method`, `/returns/${rp}/shipping`, ship)
      same(
        await api.delete(`/admin/returns/${ra}/shipping-method/${act(sa, "SHIPPING_ADD")}`, admin),
        await api.delete(`/partners/returns/${rp}/shipping/${act(sp, "SHIPPING_ADD")}`, seller.auth)
      )
      await both(`/returns/${ra}`, `/returns/${rp}`, { location_id: seller.locationId })
      await both(`/returns/${ra}/request`, `/returns/${rp}/confirm`)
      expect(await money(op.id)).toEqual(await money(oa.id))

      await both(`/returns/${ra}/receive`, `/returns/${rp}/receive`)
      await both(`/returns/${ra}/receive-items`, `/returns/${rp}/receive-items`, items(oa.line, 1), items(op.line, 1))
      await both(`/returns/${ra}/dismiss-items`, `/returns/${rp}/dismiss-items`, items(oa.line, 1), items(op.line, 1))
      await both(`/returns/${ra}/receive/confirm`, `/returns/${rp}/receive/confirm`)
      // Both pieces are back: 2000 was paid and is owed back. Nothing was refunded.
      expect(await money(op.id)).toEqual(await money(oa.id))
      expect((await money(op.id)).slice(1)).toEqual([2000, -2000, 0])

      same(await api.get(`/admin/returns/${ra}`, admin), await api.get(`/partners/returns/${rp}`, seller.auth))
      const [la, lp] = [await api.get(`/admin/returns?order_id=${oa.id}`, admin), await api.get(`/partners/returns?order_id=${op.id}`, seller.auth)]
      assertEnvelopeShape(la.data, lp.data)
      assertResourceShape(la.data.returns[0], lp.data.returns[0])
      expect(lp.data.count).toBe(1)
    })

    it("a claim that sends a replacement", async () => {
      const [oa, op] = [await seller.makeDelivered(), await seller.makeDelivered()]
      const [a0, p0] = await both("/claims", "/claims", { order_id: oa.id, type: "replace" }, { order_id: op.id, type: "replace" })
      const [ca, cp] = [a0.claim.id, p0.claim.id]
      const line = (id: string) => ({ items: [{ id, quantity: 1 }] })
      await both(`/claims/${ca}/claim-items`, `/claims/${cp}/claim-items`, line(oa.line), line(op.line))
      const back = (id: string) => ({ ...line(id), location_id: seller.locationId })
      await both(`/claims/${ca}/inbound/items`, `/claims/${cp}/inbound-items`, back(oa.line), back(op.line))
      const ship = { shipping_option_id: seller.optionId, custom_amount: 30 }
      const [ia, ip] = await both(`/claims/${ca}/inbound/shipping-method`, `/claims/${cp}/inbound-shipping`, ship)
      const act = (d: any) => stagedActions(d.order_preview).find((x: any) => x.action === "SHIPPING_ADD").id
      await both(`/claims/${ca}/inbound/shipping-method/${act(ia)}`, `/claims/${cp}/inbound-shipping/${act(ip)}`, { custom_amount: 35 })
      await both(`/claims/${ca}/outbound/items`, `/claims/${cp}/outbound-items`, { items: [{ variant_id: seller.variantId, quantity: 1 }] })
      await both(`/claims/${ca}/outbound/shipping-method`, `/claims/${cp}/outbound-shipping`, { shipping_option_id: seller.optionId, custom_amount: 0 })
      await both(`/claims/${ca}/request`, `/claims/${cp}/request`)
      expect(await money(op.id)).toEqual(await money(oa.id))
      same(await api.get(`/admin/claims/${ca}`, admin), await api.get(`/partners/claims/${cp}`, seller.auth))
      const [la, lp] = [await api.get(`/admin/claims?order_id=${oa.id}`, admin), await api.get(`/partners/claims?order_id=${op.id}`, seller.auth)]
      assertEnvelopeShape(la.data, lp.data)
      assertResourceShape(la.data.claims[0], lp.data.claims[0])
    })

    it("an exchange, and throwing one away", async () => {
      const [oa, op] = [await seller.makeDelivered(), await seller.makeDelivered()]
      const [a0, p0] = await both("/exchanges", "/exchanges", { order_id: oa.id }, { order_id: op.id })
      const [xa, xp] = [a0.exchange.id, p0.exchange.id]
      const back = (id: string) => ({ items: [{ id, quantity: 1 }], location_id: seller.locationId })
      await both(`/exchanges/${xa}/inbound/items`, `/exchanges/${xp}/inbound-items`, back(oa.line), back(op.line))
      const [ua, up] = await both(`/exchanges/${xa}/outbound/items`, `/exchanges/${xp}/outbound-items`, { items: [{ variant_id: seller.variantId, quantity: 1 }] })
      const act = (d: any) => actionId(d.order_preview, "ITEM_ADD")
      await both(`/exchanges/${xa}/outbound/items/${act(ua)}`, `/exchanges/${xp}/outbound-items/${act(up)}`, { quantity: 2 })
      const ship = { shipping_option_id: seller.optionId, custom_amount: 60 }
      const [sa, sp] = await both(`/exchanges/${xa}/outbound/shipping-method`, `/exchanges/${xp}/outbound-shipping`, ship)
      const out = (d: any) => actionId(d.order_preview, "SHIPPING_ADD")
      same(
        await api.delete(`/admin/exchanges/${xa}/outbound/shipping-method/${out(sa)}`, admin),
        await api.delete(`/partners/exchanges/${xp}/outbound-shipping/${out(sp)}`, seller.auth)
      )
      await both(`/exchanges/${xa}/request`, `/exchanges/${xp}/request`)
      expect(await money(op.id)).toEqual(await money(oa.id))
      // One back, two out: the buyer owes one more. Nothing was charged.
      expect((await money(op.id)).slice(1)).toEqual([2000, 1000, 0])
      same(await api.get(`/admin/exchanges/${xa}`, admin), await api.get(`/partners/exchanges/${xp}`, seller.auth))

      const [o2, o3] = [await seller.makeDelivered(), await seller.makeDelivered()]
      const da = (await api.post("/admin/exchanges", { order_id: o2.id }, admin)).data.exchange.id
      const dp = (await api.post("/partners/exchanges", { order_id: o3.id }, seller.auth)).data.exchange.id
      const a = await api.delete(`/admin/exchanges/${da}/request`, admin)
      const p = await api.post(`/partners/exchanges/${dp}/request/cancel`, {}, seller.auth)
      expect({ ...p.data, id: "x" }).toEqual({ ...a.data, id: "x" })
    })

    it("refuses a malformed body the way admin does", async () => {
      const o = await seller.makeDelivered()
      const ret = (await api.post("/partners/returns", { order_id: o.id }, seller.auth)).data.return.id
      for (const [a, p, body] of [
        ["/returns", "/returns", {}],
        ["/claims", "/claims", { order_id: o.id, type: "wish" }],
        ["/exchanges", "/exchanges", { order_id: 4 }],
        [`/returns/${ret}/request-items`, `/returns/${ret}/items`, { items: [{ id: o.line, quantity: "1" }] }],
        [`/returns/${ret}/shipping-method`, `/returns/${ret}/shipping`, {}],
      ] as const) {
        const ra = await settle(api.post(`/admin${a}`, body, admin))
        const rp = await settle(api.post(`/partners${p}`, body, seller.auth))
        expect([p, rp.status, rp.data]).toEqual([p, ra.status, ra.data])
        expect(rp.status).toBe(400)
      }
    })
  })
})
