import { getSharedTestEnv, setupSharedTestSuite } from "../shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../../helpers/create-admin-user"
import { assertEnvelopeShape, assertResourceShape } from "./_helpers"
import { actionId, makeSeller, Seller, settle, stagedActions } from "./_seller"

jest.setTimeout(180 * 1000)

/**
 * The same edit made twice: once through admin's routes, once through the
 * partner's, on two orders of one store. Every answer is compared.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner ↔ Admin parity: draft order edits and order edits", () => {
    let admin: Record<string, any>
    let seller: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seller = await makeSeller(api, admin, "edit")
    })

    const same = (a: any, p: any, key: string) => {
      expect(p.status).toBe(a.status)
      assertEnvelopeShape(a.data, p.data)
      assertResourceShape(a.data[key], p.data[key])
      expect(Number(p.data[key].total)).toBeCloseTo(Number(a.data[key].total), 2)
      const staged = (o: any) => stagedActions(o).map((x: any) => x.action).sort()
      expect(staged(p.data[key])).toEqual(staged(a.data[key]))
    }

    it("a draft edit, step by step", async () => {
      const coupon = await seller.makeCoupon()
      const [da, dp] = [await seller.makeDraft(), await seller.makeDraft()]
      const A = `/admin/draft-orders/${da.id}/edit`
      const P = `/partners/draft-orders/${dp.id}/edit`
      const both = async (path: string, body: any = {}, bodyP: any = body, pathP = path) => {
        const a = await api.post(`${A}${path}`, body, admin)
        const p = await api.post(`${P}${pathP}`, bodyP, seller.auth)
        same(a, p, "draft_order_preview")
        return [a.data.draft_order_preview, p.data.draft_order_preview]
      }

      await both("")
      const [ia, ip] = await both("/items", { items: [{ title: "Gift wrap", quantity: 1, unit_price: 50 }] })
      await both(`/items/${actionId(ia, "ITEM_ADD")}`, { quantity: 2 }, undefined, `/items/${actionId(ip, "ITEM_ADD")}`)
      await both(`/items/item/${da.items[0].id}`, { quantity: 3 }, undefined, `/items/item/${dp.items[0].id}`)
      await both("/promotions", { promo_codes: [coupon.code] })
      const [sa, sp] = await both("/shipping-methods", { shipping_option_id: seller.optionId })
      const ship = { shipping_option_id: seller.optionId, custom_amount: 90 }
      await both(`/shipping-methods/${actionId(sa, "SHIPPING_ADD")}`, ship, ship, `/shipping-methods/${actionId(sp, "SHIPPING_ADD")}`)
      await both("/request")
      const [, done] = await both("/confirm")
      expect(done.shipping_methods.map((m: any) => Number(m.amount))).toEqual([90])

      // Convert: admin's name, admin's envelope.
      const ca = await api.post(`/admin/draft-orders/${da.id}/convert-to-order`, {}, admin)
      const cp = await api.post(`/partners/draft-orders/${dp.id}/convert-to-order`, {}, seller.auth)
      expect(cp.status).toBe(ca.status)
      assertEnvelopeShape(ca.data, cp.data)
      assertResourceShape(ca.data.order, cp.data.order)
      expect(cp.data.order).toMatchObject({ id: dp.id, status: "pending" })
      // Neither answer names it by default, so read it back.
      const { data } = await api.get(`/admin/orders/${dp.id}?fields=is_draft_order`, admin)
      expect(data.order.is_draft_order).toBe(false)
    })

    it("throwing a draft edit away answers as admin does", async () => {
      const [da, dp] = [await seller.makeDraft(), await seller.makeDraft()]
      await api.post(`/admin/draft-orders/${da.id}/edit`, {}, admin)
      await api.post(`/partners/draft-orders/${dp.id}/edit`, {}, seller.auth)
      const a = await api.delete(`/admin/draft-orders/${da.id}/edit`, admin)
      const p = await api.delete(`/partners/draft-orders/${dp.id}/edit`, seller.auth)
      expect(p.status).toBe(a.status)
      expect({ ...p.data, id: "x" }).toEqual({ ...a.data, id: "x" })
    })

    it("an order edit: an existing line, then shipping", async () => {
      const [oa, op] = [await seller.makeOrder(), await seller.makeOrder()]
      const line = async (id: string) => (await api.get(`/admin/orders/${id}`, admin)).data.order.items[0].id
      await api.post("/admin/order-edits", { order_id: oa }, admin)
      await api.post("/partners/order-edits", { order_id: op }, seller.auth)
      const A = `/admin/order-edits/${oa}`
      const P = `/partners/order-edits/${op}`

      same(
        await api.post(`${A}/items/item/${await line(oa)}`, { quantity: 3 }, admin),
        await api.post(`${P}/items/item/${await line(op)}`, { quantity: 3 }, seller.auth),
        "order_preview"
      )
      const sa = await api.post(`${A}/shipping-method`, { shipping_option_id: seller.optionId }, admin)
      const sp = await api.post(`${P}/shipping-method`, { shipping_option_id: seller.optionId }, seller.auth)
      same(sa, sp, "order_preview")
      const act = (r: any) => actionId(r.data.order_preview, "SHIPPING_ADD")
      same(
        await api.post(`${A}/shipping-method/${act(sa)}`, { custom_amount: 75 }, admin),
        await api.post(`${P}/shipping-method/${act(sp)}`, { custom_amount: 75 }, seller.auth),
        "order_preview"
      )
      // What the portal reads while an edit is open.
      const va = await api.get(`/admin/orders/${oa}/preview`, admin)
      const vp = await api.get(`/partners/orders/${op}/preview`, seller.auth)
      same(va, vp, "order")
      expect(vp.data.order.order_change.change_type).toBe("edit")

      same(
        await api.delete(`${A}/shipping-method/${act(sa)}`, admin),
        await api.delete(`${P}/shipping-method/${act(sp)}`, seller.auth),
        "order_preview"
      )
    })

    it("refuses a malformed body the way admin does", async () => {
      const [oa, op] = [await seller.makeOrder(), await seller.makeOrder()]
      const draft = await seller.makeDraft()
      for (const [a, p, body] of [
        [`/admin/order-edits/${oa}/shipping-method`, `/partners/order-edits/${op}/shipping-method`, {}],
        [`/admin/order-edits/${oa}/items/item/x`, `/partners/order-edits/${op}/items/item/x`, { quantity: "3" }],
        [`/admin/draft-orders/${draft.id}/edit/items`, `/partners/draft-orders/${draft.id}/edit/items`, { items: [{ quantity: 1 }] }],
      ] as const) {
        const ra = await settle(api.post(a, body, admin))
        const rp = await settle(api.post(p, body, seller.auth))
        expect([p, rp.status, rp.data]).toEqual([p, ra.status, ra.data])
      }
    })
  })
})
