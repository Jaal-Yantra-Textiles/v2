import { buyerChosenCarrier, DECLINE_AFTER_LABEL, whyCannotDecline } from "../dropship-maker-actions"
import {
  acceptedButtons,
  dropshipButtonId,
  newOrderButtons,
  parseDropshipButtonId,
  parseWeightGrams,
  pendingLabelAsk,
  LABEL_ASK_TTL_MS,
} from "../dropship-whatsapp-actions"
import { makerEmailData, DROPSHIP_MAKER_CANCELLED_TEMPLATE, DROPSHIP_MAKER_NEW_TEMPLATE } from "../dropship-maker-email"
import { composeDropshipCancelled, dropshipCancelledBellText } from "../dropship-maker-alerts"
import { notChosenBellText } from "../estimate-not-chosen-notice"
import * as Handlebars from "handlebars"

describe("#3096 drop-ship maker actions", () => {
  describe("whyCannotDecline", () => {
    it("new or accepted: may decline", () => {
      expect(whyCannotDecline({ status: "new" })).toBeNull()
      expect(whyCannotDecline({ status: "accepted" })).toBeNull()
    })
    it("label booked: refused, pointing at JYT", () => {
      expect(whyCannotDecline({ status: "label_booked" })).toBe(DECLINE_AFTER_LABEL)
    })
    it("shipped or delivered: refused", () => {
      expect(whyCannotDecline({ status: "shipped" })).toMatch(/already left/)
      expect(whyCannotDecline({ status: "delivered" })).toMatch(/already left/)
    })
  })

  describe("buyerChosenCarrier", () => {
    it("reads the courier the buyer picked from the option's provider", () => {
      expect(buyerChosenCarrier([{ shipping_option: { provider_id: "delhivery_delhivery" } }])).toBe("delhivery")
      expect(buyerChosenCarrier([{ shipping_option: { provider_id: "dtdc_dtdc" } }])).toBe("dtdc")
    })
    it("never guesses: a manual or unknown option → null", () => {
      expect(buyerChosenCarrier([{ shipping_option: { provider_id: "manual_manual" } }])).toBeNull()
      expect(buyerChosenCarrier([])).toBeNull()
      expect(buyerChosenCarrier(null)).toBeNull()
    })
  })

  describe("WhatsApp button ids", () => {
    it("round-trip each action", () => {
      for (const a of ["acc", "dec", "lbl", "open"] as const) {
        expect(parseDropshipButtonId(dropshipButtonId(a, "order_01ABC"))).toEqual({ action: a, order_id: "order_01ABC" })
      }
      expect(parseDropshipButtonId(dropshipButtonId("dr", "order_01ABC", "stock"))).toEqual({
        action: "dr",
        reason: "stock",
        order_id: "order_01ABC",
      })
    })
    it("anything else is not ours", () => {
      expect(parseDropshipButtonId("accept_prod_run_1")).toBeNull()
      expect(parseDropshipButtonId("ds_dr_nonsense_order_1")).toBeNull()
      expect(parseDropshipButtonId("ds_zap_order_1")).toBeNull()
      expect(parseDropshipButtonId(undefined)).toBeNull()
    })
    it("new order: Accept / Decline / Open — 3 buttons, titles fit WhatsApp's 20 chars", () => {
      const b = newOrderButtons("order_1")
      expect(b.map((x) => x.title)).toEqual(["Accept", "Decline", "Open order"])
      expect([...b, ...acceptedButtons("order_1")].every((x) => x.title.length <= 20 && x.id.length <= 256)).toBe(true)
      expect(acceptedButtons("order_1").map((x) => x.title)).toEqual(["Book label", "Open order"])
    })
  })

  describe("parseWeightGrams", () => {
    it.each([
      ["900", 900],
      ["900 g", 900],
      ["900gm", 900],
      ["0.9 kg", 900],
      ["1.25kg", 1250],
      ["1,200", 1200],
    ])("%s → %d g", (t, g) => expect(parseWeightGrams(t)).toBe(g))
    it.each(["hello", "", "5", "999999", "-3", "900 boxes"])("%s → not a weight", (t) => expect(parseWeightGrams(t)).toBeNull())
  })

  describe("pendingLabelAsk", () => {
    const now = Date.parse("2026-12-27T10:00:00Z")
    const ask = { order_id: "order_1", carrier: "delhivery", asked_at: "2026-12-27T09:50:00Z" }
    it("live within 30 minutes", () => {
      expect(pendingLabelAsk({ pending_dropship_label: ask }, now)).toEqual(ask)
    })
    it("expired after 30 minutes, or absent", () => {
      expect(pendingLabelAsk({ pending_dropship_label: ask }, Date.parse(ask.asked_at) + LABEL_ASK_TTL_MS + 1)).toBeNull()
      expect(pendingLabelAsk({}, now)).toBeNull()
    })
  })

  describe("cancel message", () => {
    const base = { greet_name: "Rahim", language: "english", seller_name: "Silau", display_id: 350, items: [{ title: "Quilt", quantity: 2 }] }
    it("with a label: says the AWB was cancelled and not to hand it over", () => {
      const t = composeDropshipCancelled({ ...base, awb: "AWB123" })
      expect(t).toMatch(/order #350 for Silau was CANCELLED/)
      expect(t).toMatch(/AWB AWB123\) was cancelled too/)
      expect(dropshipCancelledBellText({ seller_name: "Silau", display_id: 350, awb: "AWB123" }).description).toMatch(/AWB123/)
    })
    it("without a label: says none was booked", () => {
      expect(composeDropshipCancelled({ ...base, awb: null })).toMatch(/No courier label had been booked/)
      expect(composeDropshipCancelled({ ...base, language: "hinglish", awb: null })).toMatch(/CANCEL ho gaya/)
    })
  })

  describe("maker emails", () => {
    const facts = {
      seller_name: "Silau",
      display_id: 350,
      order_id: "order_1",
      items: [{ title: "Quilt", variant_title: "Queen", quantity: 2 }],
      ship_to: { city: "Srinagar", postal_code: "190002" },
      order_url: "https://partner.jaalyantra.com/orders/ship-for-sellers/order_1",
    }
    it("new order: portal links only (signed-in), never an action link", () => {
      const d = makerEmailData(facts, "Rahim", new Date("2026-12-27"))
      const html = Handlebars.compile(DROPSHIP_MAKER_NEW_TEMPLATE.html_content)(d)
      expect(Handlebars.compile(DROPSHIP_MAKER_NEW_TEMPLATE.subject)(d)).toBe("New order #350 to ship for Silau")
      expect(html).toContain(`href="${facts.order_url}"`)
      expect(html).toContain(`href="${facts.order_url}/create-shipment"`)
      expect(html).toContain("Srinagar 190002")
      expect(html).not.toMatch(/token=|signature=/)
    })
    it("cancelled: AWB shown when a label was booked", () => {
      const d = makerEmailData({ ...facts, awb: "AWB123" }, null)
      const html = Handlebars.compile(DROPSHIP_MAKER_CANCELLED_TEMPLATE.html_content)(d)
      expect(html).toContain("AWB <strong>AWB123</strong>")
      expect(d.greet_name).toBe("there")
    })
  })

  it("not-chosen bell names no maker and no price", () => {
    const t = notChosenBellText("Indigo Kurta")
    expect(t.title).toBe("The producer chose another maker")
    expect(t.description).not.toMatch(/₹|\d{3,}/)
  })
})
