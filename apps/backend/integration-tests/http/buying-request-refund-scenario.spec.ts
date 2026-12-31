/**
 * A deposit refund PayU has taken but not finished (#2984). PayU answers "yes"
 * to a refund it only queued, so the deposit is `refunded`, and the buyer reads
 * that the money is back, only once PayU itself says so.
 */
import { sweepEnquiryDeposits } from "../../src/lib/buying-requests/deposit"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { answer, buyer, depositEnv, openShop } from "../helpers/buying-request-world"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

jest.setTimeout(300 * 1000)

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const REQUESTED = "buying-request-deposit-refund-requested"
const RETURNED = "buying-request-deposit-refunded"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a deposit refund that takes its time", () => {
    let admin: any
    let shop: QuoteFixture
    let asha: ReturnType<typeof buyer>
    let n = 0

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      admin = (await getAuthHeaders(api)).headers
      shop = await setupQuoteFixture(api, getContainer)
      await openShop(api, admin, shop)
      asha = buyer(api, getContainer, env, shop)
    })
    beforeEach(() => {
      env.paid.clear()
      Object.assign(env.state, { refunds: [], refundsFail: false, refundStatus: "queued", answerLost: false })
    })
    afterAll(() => {
      env.state.refundStatus = "success"
      env.restore()
    })

    const paid = async () => {
      const r = await asha.sendPaid({ email: `slow-${++n}-${shop.unique}@buyer.test` })
      await asha.until(() => asha.depositOf(r.id), (d) => d.status === "held")
      return { ...r, email: (await asha.enquiryOf(r.id)).for_customer_email as string }
    }
    const decline = (id: string) => answer(api.post(`/partners/enquiries/${id}/decline`, {}, { headers: shop.headers }))
    const later = (ms: number) => sweepEnquiryDeposits(getContainer(), new Date(Date.now() + ms))
    const mails = async (email: string) =>
      (await asha.notes((x) => x.to === email && [REQUESTED, RETURNED].includes(x.template))).map((x) => x.template).sort()
    const staffTold = async (title: string, about: string) => (await asha.notes((x) => x.data?.title === title && String(x.data?.description).includes(about))).length

    it("queued: still on its way, and only PayU's own success closes it", async () => {
      const r = await paid()
      expect((await decline(r.id)).status).toBe(200)
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refunding", refunded_at: null, refund_error: null })
      expect(await mails(r.email)).toEqual([REQUESTED])
      const [asked] = await asha.notes((x) => x.to === r.email && x.template === REQUESTED)
      expect(JSON.stringify(asked.data)).not.toMatch(/have returned|was returned/i)
      expect((await asha.status(r.token)).data.request.deposit.status).toBe("refunding")

      for (const status of ["queued", "pending", "od_hit", "a word we never saw", null]) {
        env.state.refunds[0].status = status
        await later(HOUR)
        expect((await asha.depositOf(r.id)).status).toBe("refunding")
      }
      expect(await mails(r.email)).toEqual([REQUESTED])

      env.state.refunds[0].status = "success"
      await later(HOUR)
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refunded", refund_reason: "declined" })
      expect((await asha.depositOf(r.id)).refunded_at).toBeTruthy()
      await later(HOUR)
      expect(await mails(r.email)).toEqual([RETURNED, REQUESTED].sort())
      expect(env.state.refunds).toHaveLength(1)
    })

    it("PayU fails it afterwards: staff hear, the buyer is not told it came, and a new refund goes out", async () => {
      const r = await paid()
      await decline(r.id)
      env.state.refunds[0].status = "failure"
      await later(HOUR)
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refund_failed", refund_attempts: 1, refund_error: expect.stringContaining("failed afterwards") })
      expect(await staffTold("A buying request deposit was not refunded", r.email)).toBe(1)
      expect(await mails(r.email)).toEqual([REQUESTED])

      await later(2 * HOUR)
      expect((await asha.depositOf(r.id)).status).toBe("refunding")
      expect(env.state.refunds).toHaveLength(2)
      expect(new Set(env.state.refunds.map((x) => x.token)).size).toBe(2)
      env.state.refunds[1].status = "success"
      await later(3 * HOUR)
      expect((await asha.depositOf(r.id)).status).toBe("refunded")
      expect(env.state.refunds).toHaveLength(2)
      expect(await mails(r.email)).toEqual([RETURNED, REQUESTED].sort())
    })

    it("the answer was lost but PayU paid it: ends as refunded, paid once", async () => {
      const r = await paid()
      env.state.answerLost = true
      await decline(r.id)
      expect((await asha.depositOf(r.id)).status).toBe("refund_failed")
      env.state.answerLost = false
      env.state.refunds[0].status = "success"
      await later(HOUR)
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refunded", refund_error: null })
      expect(env.state.refunds).toHaveLength(1)
      expect(await mails(r.email)).toEqual([RETURNED])
    })

    it("two days without a word: staff are asked to look, once", async () => {
      const r = await paid()
      await decline(r.id)
      env.state.refunds[0].status = null
      await later(DAY)
      expect(await staffTold("A deposit refund is taking long", r.email)).toBe(0)
      await later(2 * DAY + HOUR)
      await later(3 * DAY)
      expect(await staffTold("A deposit refund is taking long", r.email)).toBe(1)
      expect((await asha.depositOf(r.id)).status).toBe("refunding")
      expect(env.state.refunds).toHaveLength(1)
    })

    it("staff press Refund: taken is not an error, pressing again asks PayU and sends nothing", async () => {
      const r = await paid()
      const press = () => answer(api.post(`/admin/quote-enquiries/${r.id}/refund-deposit`, {}, { headers: admin }))
      const first = await press()
      expect([first.status, first.data.enquiry.deposit.status]).toEqual([200, "refunding"])
      const both = await Promise.all([press(), press(), later(HOUR)])
      expect((both[0] as any).status).toBe(200)
      expect(env.state.refunds).toHaveLength(1)
      env.state.refunds[0].status = "success"
      expect((await press()).data.enquiry.deposit.status).toBe("refunded")
      expect((await press()).status).toBe(400)
    })
  })
})
