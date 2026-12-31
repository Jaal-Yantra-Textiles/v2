import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { actionId, makeSeller, Seller, settle } from "./partner-api-parity/_seller"

jest.setTimeout(240 * 1000)

type Attempt = [name: string, call: () => Promise<any>]

/** Make every attempt, one after another, then name each one that was not refused. */
const refusedAll = async (attempts: Attempt[], status: number) => {
  const got: Array<[string, number]> = []
  for (const [name, call] of attempts) got.push([name, (await call()).status])
  expect(got).toEqual(attempts.map(([name]) => [name, status]))
}

/**
 * Tries to break campaigns, draft order edits and order edit shipping: someone
 * else's id at every position, money that goes below zero, and steps out of
 * order. Every refusal is followed by reading the victim's row back.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("adversarial: partner campaigns and order edits", () => {
    let admin: Record<string, any>
    let me: Seller
    let other: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      me = await makeSeller(api, admin, "me")
      other = await makeSeller(api, admin, "ot")
    })

    const post = (path: string, body: any = {}, who = me) => settle(api.post(path, body, who.auth))
    const del = (path: string, body?: any, who = me) => settle(api.delete(path, body ? { ...who.auth, data: body } : who.auth))
    const get = (path: string, who = me) => settle(api.get(path, who.auth))
    const action = (r: any, type: string) => actionId(r.data.order_preview ?? r.data.draft_order_preview, type)
    const methodsOf = async (id: string) =>
      (await api.get(`/admin/orders/${id}?fields=*shipping_methods`, admin)).data.order.shipping_methods
    const totalOf = async (id: string) => Number((await api.get(`/admin/orders/${id}?fields=total`, admin)).data.order.total)
    /** A draft of `who` that already has a confirmed shipping method. */
    const draftWithShipping = async (who: Seller) => {
      const draft = await who.makeDraft()
      const E = `/partners/draft-orders/${draft.id}/edit`
      await api.post(E, {}, who.auth)
      await api.post(`${E}/shipping-methods`, { shipping_option_id: who.optionId }, who.auth)
      await api.post(`${E}/confirm`, {}, who.auth)
      return { draft, method: (await methodsOf(draft.id))[0] }
    }

    describe("campaigns", () => {
      it("another partner's campaign and JYT's are missing everywhere, and unchanged", async () => {
        const theirs = await other.makeCampaign({ name: "Theirs" })
        const jyt = (await api.post("/admin/campaigns", { name: "JYT", campaign_identifier: `jyt-${Date.now()}` }, admin)).data.campaign
        const mine = await me.makeCoupon()
        for (const id of [theirs.id, jyt.id]) {
          await refusedAll([
            ["read", () => get(`/partners/campaigns/${id}`)],
            ["update", () => post(`/partners/campaigns/${id}`, { name: "Hijack" })],
            ["put a coupon in", () => post(`/partners/campaigns/${id}/promotions`, { add: [mine.id] })],
            ["join from the coupon", () => post(`/partners/promotions/${mine.id}`, { campaign_id: id })],
            ["join while creating", () => post("/partners/promotions", {
              code: `X${Date.now()}`, type: "standard", campaign_id: id,
              application_method: { type: "percentage", target_type: "order", value: 10 },
            })],
            ["delete", () => del(`/partners/campaigns/${id}`)],
          ], 404)
          const row = (await api.get(`/admin/campaigns/${id}?fields=%2Bpromotions.id`, admin)).data.campaign
          expect(row.name).toMatch(/^(Theirs|JYT)$/)
          expect(row.promotions).toEqual([])
        }
        const list = (await get("/partners/campaigns")).data
        expect(list).toMatchObject({ campaigns: [], count: 0 })
      })

      it("query filters cannot widen the list, and ?fields= cannot walk out of it", async () => {
        const theirs = await other.makeCampaign({ name: "Theirs" })
        const mine = await me.makeCampaign({ name: "Mine" })
        for (const qs of [`$or[0][campaign_identifier]=${theirs.campaign_identifier}`, `campaign_identifier=${theirs.campaign_identifier}`, "q=Theirs"]) {
          const r = await get(`/partners/campaigns?${qs}`)
          expect([qs, JSON.stringify(r.data).includes(theirs.id)]).toEqual([qs, false])
        }
        const walked = await get(`/partners/campaigns/${mine.id}?fields=id,*partners,partners.*,promotions.rules.*,promotions.application_method.*`)
        expect(JSON.stringify(walked.data)).not.toContain(me.partnerId)
        expect(JSON.stringify(walked.data)).not.toContain("sales_channel_id")
      })

      it("a foreign coupon cannot be put in, even beside an own one, and nothing is half done", async () => {
        const mine = await me.makeCampaign()
        const own = await me.makeCoupon()
        const theirs = await other.makeCoupon()
        const jyt = (
          await api.post("/admin/promotions", {
            code: `JYT${Date.now()}`, type: "standard", status: "active",
            application_method: { type: "percentage", target_type: "order", value: 5 },
          }, admin)
        ).data.promotion
        for (const foreign of [theirs.id, jyt.id, "promo_none"]) {
          expect((await post(`/partners/campaigns/${mine.id}/promotions`, { add: [own.id, foreign] })).status).toBe(404)
          expect((await post(`/partners/campaigns/${mine.id}/promotions`, { remove: [foreign] })).status).toBe(404)
        }
        const after = (await get(`/partners/campaigns/${mine.id}?fields=%2Bpromotions.id`)).data.campaign
        expect(after.promotions).toEqual([])
      })

      it("a coupon JYT put in its own campaign stays there, and that campaign stays out of sight", async () => {
        const jyt = (await api.post("/admin/campaigns", { name: "JYT", campaign_identifier: `jyt-${Date.now()}` }, admin)).data.campaign
        const coupon = await me.makeCoupon()
        await api.post(`/admin/campaigns/${jyt.id}/promotions`, { add: [coupon.id] }, admin)
        const mine = await me.makeCampaign()

        expect((await post(`/partners/campaigns/${mine.id}/promotions`, { add: [coupon.id] })).status).toBe(400)
        expect((await post(`/partners/promotions/${coupon.id}`, { campaign_id: null })).status).toBe(400)
        expect(JSON.stringify((await get(`/partners/promotions/${coupon.id}`)).data)).not.toContain(jyt.id)
        const row = (await api.get(`/admin/campaigns/${jyt.id}?fields=%2Bpromotions.id`, admin)).data.campaign
        expect(row.promotions.map((p: any) => p.id)).toEqual([coupon.id])
      })

      it("a body id cannot redirect an update, and a deleted campaign is gone", async () => {
        const theirs = await other.makeCampaign({ name: "Theirs" })
        const mine = await me.makeCampaign({ name: "Mine" })
        await post(`/partners/campaigns/${mine.id}`, { id: theirs.id, name: "Changed" })
        expect((await get(`/partners/campaigns/${theirs.id}`, other)).data.campaign.name).toBe("Theirs")

        await del(`/partners/campaigns/${mine.id}`)
        expect((await get(`/partners/campaigns/${mine.id}`)).status).toBe(404)
        expect((await del(`/partners/campaigns/${mine.id}`)).status).toBe(404)
        expect((await get("/partners/campaigns")).data.count).toBe(0)
      })

      it("two partners both run SUMMER and neither ever sees the other, or the hidden prefix", async () => {
        const mine = await me.makeCampaign({ name: "Mine", campaign_identifier: "SUMMER" })
        const theirs = await other.makeCampaign({ name: "Theirs", campaign_identifier: "SUMMER" })
        expect([mine.campaign_identifier, theirs.campaign_identifier]).toEqual(["SUMMER", "SUMMER"])
        const coupon = await me.makeCoupon({ campaign_id: mine.id })
        const spring = await me.makeCampaign({ name: "Spring", campaign_identifier: "SPRING" })

        const seen = [
          await get(`/partners/campaigns/${mine.id}`),
          await get("/partners/campaigns?campaign_identifier=SUMMER"),
          await get("/partners/campaigns?$or[0][campaign_identifier]=SUMMER"),
          await get("/partners/campaigns?q=Mine"),
          await post(`/partners/campaigns/${mine.id}`, { campaign_identifier: "SUMMER", description: "Same name again" }),
          await post(`/partners/campaigns/${mine.id}/promotions`, { remove: [coupon.id] }),
          await post(`/partners/campaigns/${mine.id}/promotions`, { add: [coupon.id] }),
          await get(`/partners/promotions/${coupon.id}?fields=id,*campaign`),
          await get("/partners/promotions?fields=id,*campaign"),
          // A clash inside one shop, made and renamed.
          await post("/partners/campaigns", { name: "Twice", campaign_identifier: "SUMMER" }),
          await post(`/partners/campaigns/${spring.id}`, { campaign_identifier: "SUMMER" }),
        ]
        expect(seen.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 200, 400, 400])
        for (const i of [1, 2, 3]) expect(seen[i].data.campaigns.map((c: any) => [c.id, c.campaign_identifier])).toEqual([[mine.id, "SUMMER"]])
        for (const i of [9, 10]) expect(seen[i].data.message).toMatch(/SUMMER.*already exists/)
        for (const r of seen) {
          expect(JSON.stringify(r.data)).not.toMatch(new RegExp(`::|${me.partnerId}|${other.partnerId}`))
        }
        // A name typed as another shop's stored one stays a plain name of mine.
        const typed = `${other.partnerId}::SUMMER`
        const odd = await post("/partners/campaigns", { name: "Odd", campaign_identifier: typed })
        expect([odd.status, odd.data.campaign.campaign_identifier]).toEqual([200, typed])
        expect((await get(`/partners/campaigns?campaign_identifier=${encodeURIComponent(typed)}`)).data.campaigns.map((c: any) => c.id)).toEqual([odd.data.campaign.id])
      })

      it("deleting a campaign never frees a limited coupon without being asked, and never leaves one pointing at it", async () => {
        const couponOf = async (id: string) => (await api.get(`/admin/promotions/${id}?fields=id,status,campaign_id`, admin)).data.promotion
        /** What the coupon takes off a buyer's 2000 draft. */
        const worth = async (code: string) => {
          const draft = await me.makeDraft()
          const E = `/partners/draft-orders/${draft.id}/edit`
          await api.post(E, {}, me.auth)
          const r = await post(`${E}/promotions`, { promo_codes: [code] })
          return r.status === 200 ? Number(r.data.draft_order_preview.discount_total) : r.status
        }
        const plain = await me.makeCampaign()
        const free = await me.makeCoupon({ campaign_id: plain.id })
        expect((await del(`/partners/campaigns/${plain.id}`)).status).toBe(200)
        expect(await couponOf(free.id)).toMatchObject({ status: "active", campaign_id: null })
        expect(await worth(free.code)).toBe(200)

        const limits: Array<[string, any]> = [
          ["ended", { ends_at: "2020-01-01T00:00:00.000Z" }],
          ["not started", { starts_at: "2099-01-01T00:00:00.000Z" }],
          ["budget", { budget: { type: "usage", limit: 1 } }],
        ]
        for (const [what, body] of limits) {
          const campaign = await me.makeCampaign(body)
          const coupon = await me.makeCoupon({ campaign_id: campaign.id })
          const asked = await del(`/partners/campaigns/${campaign.id}`)
          expect([what, asked.status]).toEqual([what, 400])
          expect(asked.data.message).toMatch(/keep.*stop/s)
          expect([what, (await del(`/partners/campaigns/${campaign.id}?coupons=maybe`)).status]).toEqual([what, 400])
          expect(await couponOf(coupon.id)).toMatchObject({ status: "active", campaign_id: campaign.id })

          expect((await del(`/partners/campaigns/${campaign.id}?coupons=stop`)).status).toBe(200)
          expect([what, await couponOf(coupon.id)]).toEqual([what, expect.objectContaining({ status: "inactive", campaign_id: null })])
          expect(await worth(coupon.code)).not.toBe(200)
        }

        const campaign = await me.makeCampaign({ ends_at: "2099-01-01T00:00:00.000Z" })
        const kept = await me.makeCoupon({ campaign_id: campaign.id })
        expect((await del(`/partners/campaigns/${campaign.id}?coupons=keep`)).status).toBe(200)
        expect(await couponOf(kept.id)).toMatchObject({ status: "active", campaign_id: null })
        expect(await worth(kept.code)).toBe(200)
      })

      it("a campaign with JYT's coupon in it is not deleted, and that coupon stays as it was", async () => {
        const mine = await me.makeCampaign()
        const jyt = (
          await api.post("/admin/promotions", {
            code: `IN${Date.now()}`, type: "standard", status: "active", campaign_id: mine.id,
            application_method: { type: "percentage", target_type: "order", value: 5 },
          }, admin)
        ).data.promotion
        for (const qs of ["", "?coupons=stop", "?coupons=keep"]) {
          expect((await del(`/partners/campaigns/${mine.id}${qs}`)).status).toBe(400)
        }
        const row = (await api.get(`/admin/promotions/${jyt.id}?fields=id,status,campaign_id`, admin)).data.promotion
        expect(row).toMatchObject({ status: "active", campaign_id: mine.id })
      })

      it("nobody signed in gets nothing", async () => {
        expect((await settle(api.get("/partners/campaigns"))).status).toBe(401)
        expect((await settle(api.post("/partners/draft-orders/order_x/edit", {}))).status).toBe(401)
        expect((await settle(api.post("/partners/order-edits/order_x/shipping-method", {}))).status).toBe(401)
      })
    })

    describe("draft order edits", () => {
      it("another partner's draft is missing on every route, and its open edit survives", async () => {
        const { draft, method } = await draftWithShipping(other)
        const E = `/partners/draft-orders/${draft.id}/edit`
        await api.post(E, {}, other.auth)
        const added = await api.post(`${E}/items`, { items: [{ title: "Wrap", quantity: 1, unit_price: 10 }] }, other.auth)
        const act = action(added, "ITEM_ADD")
        const opt = { shipping_option_id: me.optionId }
        const tries: Attempt[] = [
          ["begin", () => post(E)], ["cancel", () => del(E)], ["request", () => post(`${E}/request`)], ["confirm", () => post(`${E}/confirm`)],
          ["add item", () => post(`${E}/items`, { items: [{ title: "x", quantity: 1, unit_price: 1 }] })],
          ["update item", () => post(`${E}/items/item/${draft.items[0].id}`, { quantity: 1 })],
          ["update action", () => post(`${E}/items/${act}`, { quantity: 5 })],
          ["remove action", () => del(`${E}/items/${act}`)],
          ["coupon", () => post(`${E}/promotions`, { promo_codes: [] })],
          ["coupon off", () => del(`${E}/promotions`, { promo_codes: [] })],
          ["ship", () => post(`${E}/shipping-methods`, opt)],
          ["ship action", () => post(`${E}/shipping-methods/${act}`, opt)],
          ["ship action off", () => del(`${E}/shipping-methods/${act}`)],
          ["ship method", () => post(`${E}/shipping-methods/method/${method.id}`, { custom_amount: 0 })],
          ["ship method off", () => del(`${E}/shipping-methods/method/${method.id}`)],
          ["convert", () => post(`/partners/draft-orders/${draft.id}/convert-to-order`)],
        ]
        await refusedAll(tries, 404)
        const still = (await api.post(`${E}/confirm`, {}, other.auth)).data.draft_order_preview
        expect(still.items.map((i: any) => i.title)).toContain("Wrap")
        expect((await methodsOf(draft.id)).map((m: any) => Number(m.amount))).toEqual([120])
      })

      it("foreign ids nested in the partner's own draft are refused and untouched", async () => {
        const { draft: theirDraft, method: theirMethod } = await draftWithShipping(other)
        const theirCoupon = await other.makeCoupon()
        const mine = await me.makeDraft()
        const E = `/partners/draft-orders/${mine.id}/edit`
        await post(E)
        await api.post(`/partners/draft-orders/${theirDraft.id}/edit`, {}, other.auth)
        const theirAdd = await api.post(`/partners/draft-orders/${theirDraft.id}/edit/shipping-methods`, { shipping_option_id: other.optionId }, other.auth)
        const theirAct = action(theirAdd, "SHIPPING_ADD")
        const myAct = action(await post(`${E}/shipping-methods`, { shipping_option_id: me.optionId }), "SHIPPING_ADD")

        const tries: Attempt[] = [
          ["variant", () => post(`${E}/items`, { items: [{ variant_id: other.variantId, quantity: 1 }] })],
          ["variant with a title", () => post(`${E}/items`, { items: [{ variant_id: other.variantId, title: "mine", quantity: 1 }] })],
          ["item", () => post(`${E}/items/item/${theirDraft.items[0].id}`, { quantity: 1, unit_price: 1 })],
          ["action", () => post(`${E}/items/${theirAct}`, { quantity: 1 })],
          ["action off", () => del(`${E}/items/${theirAct}`)],
          ["coupon", () => post(`${E}/promotions`, { promo_codes: [theirCoupon.code] })],
          ["option", () => post(`${E}/shipping-methods`, { shipping_option_id: other.optionId })],
          ["option on own action", () => post(`${E}/shipping-methods/${myAct}`, { shipping_option_id: other.optionId })],
          ["ship action", () => post(`${E}/shipping-methods/${theirAct}`, { shipping_option_id: me.optionId, custom_amount: 1 })],
          ["ship action off", () => del(`${E}/shipping-methods/${theirAct}`)],
          ["method", () => post(`${E}/shipping-methods/method/${theirMethod.id}`, { custom_amount: 1 })],
          ["method off", () => del(`${E}/shipping-methods/method/${theirMethod.id}`)],
        ]
        await refusedAll(tries, 404)
        const row = (await methodsOf(theirDraft.id)).find((m: any) => m.id === theirMethod.id)
        expect(Number(row.amount)).toBe(120)
      })

      it("nothing may go below zero", async () => {
        const { draft, method } = await draftWithShipping(me)
        const E = `/partners/draft-orders/${draft.id}/edit`
        await post(E)
        const item = action(await post(`${E}/items`, { items: [{ title: "Wrap", quantity: 1, unit_price: 10 }] }), "ITEM_ADD")
        const before = await totalOf(draft.id)
        const negatives: Attempt[] = []
        for (const [path, body] of [
          ["/items", { items: [{ title: "Refund", quantity: 1, unit_price: -900 }] }],
          ["/items", { items: [{ variant_id: me.variantId, quantity: -1 }] }],
          ["/items", { items: [{ variant_id: me.variantId, quantity: 0 }] }],
          [`/items/${item}`, { quantity: 1, unit_price: -5 }],
          [`/items/item/${draft.items[0].id}`, { quantity: -1 }],
          [`/items/item/${draft.items[0].id}`, { quantity: 1, unit_price: -5 }],
          ["/shipping-methods", { shipping_option_id: me.optionId, custom_amount: -120 }],
          [`/shipping-methods/method/${method.id}`, { custom_amount: -120 }],
        ] as const) {
          negatives.push([`${path} ${JSON.stringify(body)}`, () => post(`${E}${path}`, body)])
        }
        await refusedAll(negatives, 400)
        await del(E)
        expect(await totalOf(draft.id)).toBeCloseTo(before, 2)
        expect((await methodsOf(draft.id)).map((m: any) => Number(m.amount))).toEqual([120])
      })

      it("cancel midway leaves the draft as it was; confirming twice applies once", async () => {
        const draft = await me.makeDraft()
        const E = `/partners/draft-orders/${draft.id}/edit`
        const before = await totalOf(draft.id)
        await post(E)
        await post(`${E}/shipping-methods`, { shipping_option_id: me.optionId })
        await post(`${E}/items/item/${draft.items[0].id}`, { quantity: 9 })
        expect((await del(E)).status).toBe(200)
        expect(await totalOf(draft.id)).toBeCloseTo(before, 2)
        expect((await post(`${E}/confirm`)).status).toBeGreaterThanOrEqual(400)

        await post(E)
        await post(`${E}/shipping-methods`, { shipping_option_id: me.optionId })
        const results = await Promise.all([post(`${E}/confirm`), post(`${E}/confirm`)])
        expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1)
        expect((await methodsOf(draft.id)).length).toBe(1)
      })

      it("once it is an order, the draft routes let go of it", async () => {
        const draft = await me.makeDraft()
        const E = `/partners/draft-orders/${draft.id}/edit`
        expect((await post(`/partners/draft-orders/${draft.id}/convert-to-order`)).status).toBe(200)
        expect((await post(`/partners/draft-orders/${draft.id}/convert-to-order`)).status).toBe(404)
        expect((await post(E)).status).toBe(404)
      })
    })

    describe("order edits", () => {
      const begin = async (who = me) => {
        const orderId = await who.makeOrder()
        await api.post("/partners/order-edits", { order_id: orderId }, who.auth)
        return { orderId, E: `/partners/order-edits/${orderId}` }
      }

      it("another partner's order, option, line and action are refused", async () => {
        const theirs = await begin(other)
        const theirAct = action(await post(`${theirs.E}/shipping-method`, { shipping_option_id: other.optionId }, other), "SHIPPING_ADD")
        const theirLine = (await api.get(`/admin/orders/${theirs.orderId}`, admin)).data.order.items[0].id
        const mine = await begin()
        const tries: Attempt[] = [
          ["their order, my option", () => post(`${theirs.E}/shipping-method`, { shipping_option_id: me.optionId })],
          ["their order, line", () => post(`${theirs.E}/items/item/${theirLine}`, { quantity: 1 })],
          ["their order, action", () => post(`${theirs.E}/shipping-method/${theirAct}`, { custom_amount: 1 })],
          ["their order, undo", () => del(`${theirs.E}/shipping-method/${theirAct}`)],
          ["their preview", () => get(`/partners/orders/${theirs.orderId}/preview`)],
          ["my order, their option", () => post(`${mine.E}/shipping-method`, { shipping_option_id: other.optionId })],
          ["my order, their line", () => post(`${mine.E}/items/item/${theirLine}`, { quantity: 1 })],
          ["my order, their action", () => post(`${mine.E}/shipping-method/${theirAct}`, { custom_amount: 1 })],
          ["my order, their undo", () => del(`${mine.E}/shipping-method/${theirAct}`)],
        ]
        await refusedAll(tries, 404)
        const seen = (await get(`/partners/orders/${theirs.orderId}/preview`, other)).data.order
        expect(seen.shipping_methods.map((m: any) => Number(m.amount))).toEqual([120])
      })

      it("nothing may go below zero, on the new routes or the old ones", async () => {
        const { orderId, E } = await begin()
        const line = (await api.get(`/admin/orders/${orderId}`, admin)).data.order.items[0].id
        const act = action(await post(`${E}/shipping-method`, { shipping_option_id: me.optionId }), "SHIPPING_ADD")
        const negatives: Attempt[] = []
        for (const [path, body] of [
          ["/shipping-method", { shipping_option_id: me.optionId, custom_amount: -1 }],
          [`/shipping-method/${act}`, { custom_amount: -1 }],
          [`/items/item/${line}`, { quantity: -1 }],
          [`/items/item/${line}`, { quantity: 1, unit_price: -1 }],
          [`/items/${line}`, { quantity: 1, unit_price: -1 }],
          ["/items", { items: [{ variant_id: me.variantId, quantity: 1, unit_price: -1 }] }],
        ] as const) {
          negatives.push([`${path} ${JSON.stringify(body)}`, () => post(`${E}${path}`, body)])
        }
        await refusedAll(negatives, 400)
      })

      it("a cancelled order cannot be edited", async () => {
        const orderId = await me.makeOrder()
        await api.post(`/admin/orders/${orderId}/cancel`, {}, admin)
        const before = await totalOf(orderId)
        expect((await post("/partners/order-edits", { order_id: orderId })).status).toBe(400)
        expect((await post(`/partners/order-edits/${orderId}/shipping-method`, { shipping_option_id: me.optionId })).status).toBeGreaterThanOrEqual(400)
        expect(await totalOf(orderId)).toBeCloseTo(before, 2)
      })

      it("a completed order edits exactly as far as admin lets it", async () => {
        const [a, p] = [await me.makeOrder(), await me.makeOrder()]
        for (const id of [a, p]) await api.post(`/admin/orders/${id}/complete`, {}, admin)
        const viaAdmin = await settle(api.post("/admin/order-edits", { order_id: a }, admin))
        const viaPartner = await post("/partners/order-edits", { order_id: p })
        expect(viaPartner.status).toBe(viaAdmin.status)
      })

      it("confirming twice adds the shipping once; cancelling midway adds none", async () => {
        const { orderId, E } = await begin()
        await post(`${E}/shipping-method`, { shipping_option_id: me.optionId })
        await del(E)
        expect(await methodsOf(orderId)).toEqual([])

        await post("/partners/order-edits", { order_id: orderId })
        await post(`${E}/shipping-method`, { shipping_option_id: me.optionId })
        await post(`${E}/request`)
        await Promise.all([post(`${E}/confirm`), post(`${E}/confirm`)])
        expect((await post(`${E}/confirm`)).status).toBeGreaterThanOrEqual(400)
        expect((await methodsOf(orderId)).length).toBe(1)
      })

      it("an order sold on a deposit keeps its items and shipping, so the balance stays right", async () => {
        const { orderId, E } = await begin()
        const line = (await api.get(`/admin/orders/${orderId}?fields=*items`, admin)).data.order.items[0].id
        const act = action(await post(`${E}/shipping-method`, { shipping_option_id: me.optionId }), "SHIPPING_ADD")
        const schedules: any = getContainer().resolve("payment_schedule")
        await schedules.createPaymentSchedules({
          order_id: orderId, source_type: "manual", currency_code: "inr", total_due: 2000,
          deposit_pct: 50, deposit_amount: 1000, deposit_status: "paid", balance_amount: 1000,
          balance_status: "not_due", rail: "payu", balance_trigger: "manual",
        })
        const add = await post(`${E}/shipping-method`, { shipping_option_id: me.optionId })
        expect(add.status).toBe(400)
        // Why, in one plain line.
        expect(add.data.message).toMatch(/^[^\n]*deposit and a balance[^\n]*$/)
        expect((await post(`${E}/shipping-method/${act}`, { custom_amount: 5 })).status).toBe(400)
        await refusedAll([
          ["add an item", () => post(`${E}/items`, { items: [{ variant_id: me.variantId, quantity: 1 }] })],
          ["change a line", () => post(`${E}/items/item/${line}`, { quantity: 1 })],
          ["change a line, older route", () => post(`${E}/items/${line}`, { quantity: 1 })],
        ], 400)
        // Undoing is always allowed.
        expect((await del(`${E}/shipping-method/${act}`)).status).toBe(200)
      })
    })

    it("each campaign has exactly one owner row", async () => {
      const campaign = await me.makeCampaign()
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "partner", fields: ["id", "campaigns.id"], filters: { id: [me.partnerId, other.partnerId] } })
      const owners = data.filter((p: any) => (p.campaigns ?? []).some((c: any) => c?.id === campaign.id)).map((p: any) => p.id)
      expect(owners).toEqual([me.partnerId])
    })
  })
})
