import { nudgeText } from "../producer-nudges"
import { DROP_WORDS, SHIP_CLAIM_MS, dropChangeRefusal, dropReminder, orderRef, supplierMayShip } from "../purchase-drop"
import { assertPurchaseAllowed } from "../../workflows/inventory_orders/create-partner-purchase"

const DAY = 24 * 60 * 60 * 1000
const now = new Date("2027-01-10T12:00:00Z")

describe("where a purchase is dropped: the pure rules", () => {
  describe("dropChangeRefusal", () => {
    it("allows a change while nothing has left the supplier", () => {
      expect(dropChangeRefusal({ status: "Pending" }, false, now)).toBeNull()
      expect(dropChangeRefusal({ status: "Processing" }, false, now)).toBeNull()
    })

    it("refuses once anything was dispatched or booked, a partial shipment too", () => {
      expect(dropChangeRefusal({ status: "Processing" }, true, now)).toBe(DROP_WORDS.already_sent)
      for (const status of ["Partial", "Ready for Delivery", "Shipped", "Delivered"]) {
        expect(dropChangeRefusal({ status }, false, now)).toBe(DROP_WORDS.already_sent)
      }
    })

    it("refuses a cancelled purchase, by status or by the cancel stamp", () => {
      expect(dropChangeRefusal({ status: "Cancelled" }, false, now)).toBe(DROP_WORDS.cancelled)
      expect(dropChangeRefusal({ status: "Pending", cancelled_at: now }, false, now)).toBe(DROP_WORDS.cancelled)
    })

    it("refuses while a ship action is running, and stops refusing when a failed one has gone stale", () => {
      const fresh = new Date(now.getTime() - SHIP_CLAIM_MS + 1000)
      const stale = new Date(now.getTime() - SHIP_CLAIM_MS - 1000)
      expect(dropChangeRefusal({ status: "Processing", drop_ship_started_at: fresh }, false, now)).toBe(DROP_WORDS.sending_now)
      expect(dropChangeRefusal({ status: "Processing", drop_ship_started_at: stale }, false, now)).toBeNull()
    })
  })

  describe("supplierMayShip", () => {
    it("holds only a producer's purchase with no place chosen", () => {
      expect(supplierMayShip({ buyer_partner_id: "01FAKEBUYER", drop_choice: "later" })).toBe(false)
      expect(supplierMayShip({ buyer_partner_id: "01FAKEBUYER", drop_choice: "maker" })).toBe(true)
      expect(supplierMayShip({ buyer_partner_id: "01FAKEBUYER", drop_choice: "own_warehouse" })).toBe(true)
      // An order from before the choice existed, and an order we buy ourselves.
      expect(supplierMayShip({ buyer_partner_id: "01FAKEBUYER", drop_choice: null })).toBe(true)
      expect(supplierMayShip({ buyer_partner_id: null, drop_choice: "later" })).toBe(true)
    })
  })

  describe("dropReminder", () => {
    const since = new Date("2027-01-01T00:00:00Z")
    const order = { id: "01FAKEORDER", drop_choice: "later", status: "Processing" }
    const paid = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY)

    it("is silent before day 2, speaks once from day 2 and once more from day 5", () => {
      expect(dropReminder(order, paid(1.9), now, since)).toBeNull()
      expect(dropReminder(order, paid(2), now, since)?.key).toBe("producer-nudge:drop:01FAKEORDER:1")
      expect(dropReminder(order, paid(4.9), now, since)?.key).toBe("producer-nudge:drop:01FAKEORDER:1")
      expect(dropReminder(order, paid(5), now, since)?.key).toBe("producer-nudge:drop:01FAKEORDER:2")
      expect(dropReminder(order, paid(8), now, since)?.key).toBe("producer-nudge:drop:01FAKEORDER:2")
    })

    it("is silent when unpaid, decided, cancelled, or paid before reminders began", () => {
      expect(dropReminder(order, null, now, since)).toBeNull()
      expect(dropReminder({ ...order, drop_choice: "maker" }, paid(3), now, since)).toBeNull()
      expect(dropReminder({ ...order, status: "Cancelled" }, paid(3), now, since)).toBeNull()
      expect(dropReminder({ ...order, cancelled_at: now }, paid(3), now, since)).toBeNull()
      expect(dropReminder(order, new Date("2026-12-31T00:00:00Z"), now, since)).toBeNull()
    })
  })

  it("the reminder's words", () => {
    expect(nudgeText({ key: "k", kind: "choose_drop", supplier: "Example Weavers" }, { design: "Linen shirt", maker: "A maker" }, "Asia/Kolkata")).toEqual({
      title: "Choose where your fabric goes.",
      rest: 'Example Weavers is holding your fabric for "Linen shirt". Tell them where to send it.',
    })
  })

  it("names an order by the end of its id", () => {
    expect(orderRef("inv_order_01FAKEabc123")).toBe("ABC123")
  })

  describe("assertPurchaseAllowed with the place decided later", () => {
    const base = {
      is_producer: true,
      buyer_partner_id: "01FAKEBUYER",
      supplier: { id: "01FAKESUPPLIER", status: "active" },
      supplier_location_id: "sloc_01FAKESUP",
      lines: [{ inventory_item_id: "iitem_01FAKE", quantity: 2, price: 100 }],
      stocked_item_ids: new Set(["iitem_01FAKE"]),
    }

    it("needs no warehouse of the buyer's, so a buyer abroad can buy", () => {
      expect(assertPurchaseAllowed({ ...base, buyer_location_id: null, drop_later: true })).toEqual({
        to_location_id: "sloc_01FAKESUP",
        from_location_id: "sloc_01FAKESUP",
      })
    })

    it("still needs one when the place is the buyer's own warehouse", () => {
      expect(() => assertPurchaseAllowed({ ...base, buyer_location_id: null })).toThrow(/Set up your warehouse first/)
    })
  })
})
