/**
 * @jest-environment node
 *
 * The "Partner emails" section of the admin inventory order page: what one
 * saved reply shows. Invented addresses.
 */
import { partnerEmailRow } from "../partner-email-row"

const base = { id: "inv_ord_act_01FAKE", inventory_order_id: "inv_order_01FAKE", activity_type: "system", kind: "partner_email_reply", actor_type: "partner", occurred_at: "2027-01-01T05:00:00.000Z" }

describe("a partner's reply on the admin order page", () => {
  it("shows the sender, the words, the file names and the way to the full email", () => {
    expect(
      partnerEmailRow({
        ...base,
        summary: "The partner replied by email: We are 2 m short.",
        payload: { from: "asha@example.com", sender_known: true, text: "We are 2 m short.\nAsha", attachments: ["bill.pdf"], inbound_email_id: "inb_email_01FAKE" },
      })
    ).toEqual({
      id: "inv_ord_act_01FAKE",
      when: "2027-01-01T05:00:00.000Z",
      from: "asha@example.com",
      senderKnown: true,
      text: "We are 2 m short.\nAsha",
      attachments: ["bill.pdf"],
      inboundEmailId: "inb_email_01FAKE",
    })
  })

  it("marks an address that is not the partner's", () => {
    expect(partnerEmailRow({ ...base, payload: { from: "stranger@example.com", sender_known: false, text: "hi" } })).toMatchObject({
      from: "stranger@example.com",
      senderKnown: false,
    })
  })

  it("an older row with no text of its own shows its one line; an empty reply stays empty", () => {
    expect(partnerEmailRow({ ...base, summary: "The partner replied by email: ok", payload: { from: "asha@example.com" } })).toMatchObject({
      text: "The partner replied by email: ok",
      senderKnown: true,
      attachments: [],
      inboundEmailId: null,
    })
    expect(partnerEmailRow({ ...base, summary: "The partner replied by email: (no text)", payload: { text: "" } }).text).toBe("")
    expect(partnerEmailRow({ ...base, payload: null }).from).toBe("No address")
  })
})
