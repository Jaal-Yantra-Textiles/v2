/**
 * A partner's reply to our order email (lib/partner-order-reply.ts): which
 * order it answers, what the partner wrote without the quoted history, who it
 * came from, and that it is saved once and changes nothing else.
 * Invented names and addresses.
 */
import { partnerOrderReplyTo } from "../email-senders"
import { hashPartnerOrderToken, mintPartnerOrderToken } from "../partner-order-link"
import {
  attachmentNamesOf,
  bareAddress,
  partnerReplyClues,
  replyMessageKey,
  replySummary,
  replyTextOf,
  savePartnerOrderReply,
  trimQuotedReply,
} from "../partner-order-reply"
import { attachmentNamesFrom } from "../../utils/imap-sync"

describe("where a reply to the order email goes", () => {
  it("to the mailbox that is read, unless a deployment sets its own", () => {
    expect(partnerOrderReplyTo("AB12CD", {})).toBe("orders-inventory-external@jaalyantra.com")
    expect(partnerOrderReplyTo("AB12CD", { INBOUND_ORDERS_EMAIL: "orders@example.com" })).toBe("orders@example.com")
    expect(partnerOrderReplyTo("AB12CD", { PARTNER_ORDER_REPLY_TO: " orders+{ref}@example.com " })).toBe("orders+ab12cd@example.com")
    expect(partnerOrderReplyTo("AB12CD", { PARTNER_ORDER_REPLY_TO: "  " })).toBe("orders-inventory-external@jaalyantra.com")
  })
})

describe("which order a reply answers", () => {
  const token = mintPartnerOrderToken()

  it("reads the address, the subject and a quoted link, each on its own", () => {
    expect(partnerReplyClues({ subject: "about the cotton", to_addresses: ["Orders <orders+ab12cd@example.com>"] })).toEqual({
      ref_in_address: "AB12CD",
      ref_in_subject: null,
      token_hashes: [],
    })
    for (const subject of [
      "Re: New order from Jaal Yantra Textiles: AB12CD",
      "RE: Fwd: new order from jaal yantra textiles:ab12cd",
      "Re: New order from Jaal Yantra Textiles: AB12CD (2 items short)",
    ]) {
      expect(partnerReplyClues({ subject }).ref_in_subject).toBe("AB12CD")
    }
    const quoted = partnerReplyClues({
      subject: "cotton",
      text_body: `ok\n> https://partner.example.com/order-link/${token.raw}?action=confirm`,
      html_body: `<a href="https://partner.example.com/order-link/${token.raw}">Open</a>`,
    })
    expect(quoted).toEqual({ ref_in_address: null, ref_in_subject: null, token_hashes: [token.hash] })
    expect(token.hash).toBe(hashPartnerOrderToken(token.raw))
  })

  it("guesses from nothing else", () => {
    for (const email of [
      { subject: "Your order JH27228 has shipped" },
      { subject: "New order from Jaal Yantra Textiles: AB12CDE" },
      { subject: "New order from Jaal Yantra Textiles:" },
      { subject: null, to_addresses: ["orders@example.com", "a+toolongref@example.com"] },
      { subject: "x", text_body: "see /order-link/short and /order-link/" + "a".repeat(44) },
      {},
    ]) {
      expect(partnerReplyClues(email as any)).toEqual({ ref_in_address: null, ref_in_subject: null, token_hashes: [] })
    }
  })
})

describe("what the partner wrote", () => {
  it("is kept; the history their mail program quoted under it is cut", () => {
    const cases: [string, string][] = [
      ["We are 2 m short.\n\nOn Fri, 1 Jan 2027 at 10:00, Jaal Yantra <updates@example.com> wrote:\n> Hello Asha,\n> We would like…", "We are 2 m short."],
      ["Fine.\n\nOn 1 Jan 2027, at 10:00, Jaal Yantra\n<updates@example.com> wrote:\n\nHello", "Fine."],
      ["Will ship Monday.\r\n\r\n-----Original Message-----\r\nFrom: x", "Will ship Monday."],
      ["Noted\n\nFrom: Jaal Yantra <updates@example.com>\nSent: Friday\nTo: asha@example.com\n\nHello", "Noted"],
      ["Yes\n________________________________\nFrom: someone", "Yes"],
      ["Can do 8 only\n\nHello Asha,\n\nWe would like to order these from you:\nTest cotton 10 m", "Can do 8 only"],
      ["Line one\n\n\n\nLine two   \n> old", "Line one\n\nLine two"],
      ["From: my cousin has the loom this week", "From: my cousin has the loom this week"],
      ["On the other order we are fine", "On the other order we are fine"],
    ]
    for (const [raw, kept] of cases) expect(trimQuotedReply(raw)).toBe(kept)
    expect(trimQuotedReply("> only history")).toBe("")
    expect(trimQuotedReply("x".repeat(9000))).toHaveLength(4000)
  })

  it("is read from the HTML when there is no plain text, without the quoted block", () => {
    expect(
      replyTextOf({
        text_body: "  ",
        html_body: `<div>We are 2&nbsp;m short &amp; sorry.<br>Asha</div><blockquote><p>Hello Asha, We would like…</p></blockquote>`,
      })
    ).toBe("We are 2 m short & sorry.\nAsha")
    expect(replyTextOf({ html_body: `<p>Ok</p><div class="gmail_quote gmail_quote_container"><div>On … wrote:</div></div>` })).toBe("Ok")
    expect(replyTextOf({ html_body: `<style>p{color:red}</style><script>alert(1)</script><p>Hi</p>` })).toBe("Hi")
    // Plain text wins when there is some.
    expect(replyTextOf({ text_body: "plain", html_body: "<p>html</p>" })).toBe("plain")
  })
})

describe("who it came from, and the files", () => {
  it("reads the bare address out of whatever the From line holds", () => {
    expect(bareAddress("Asha Test <Asha@Example.com>")).toBe("asha@example.com")
    expect(bareAddress("asha@example.com")).toBe("asha@example.com")
    expect(bareAddress('"asha@example.com" <other@example.com>')).toBe("other@example.com")
    expect(bareAddress("unknown")).toBeNull()
    expect(bareAddress(null)).toBeNull()
  })

  it("lists real attachments by name, not the pictures inside the text", () => {
    expect(
      attachmentNamesFrom([
        { filename: "bill.pdf", contentDisposition: "attachment" },
        { filename: "logo.png", contentDisposition: "inline", related: true },
        { filename: "photo.jpg" },
        { contentDisposition: "attachment" },
        null,
      ])
    ).toEqual(["bill.pdf", "photo.jpg", "(no name)"])
    expect(attachmentNamesFrom(undefined)).toEqual([])
    expect(attachmentNamesOf({ metadata: { attachment_names: ["bill.pdf", "", 7, "a\nb"] } })).toEqual(["bill.pdf", "7", "a b"])
    expect(attachmentNamesOf({ metadata: { attachment_names: "bill.pdf" } })).toEqual([])
    expect(attachmentNamesOf({})).toEqual([])
  })

  it("writes one line for the timeline, and marks an address that is not the partner's", () => {
    expect(replySummary({ sender: "asha@example.com", sender_known: true, text: "We are 2 m\nshort.", attachments: [] })).toBe(
      "The partner replied by email: We are 2 m short."
    )
    expect(replySummary({ sender: "who@example.com", sender_known: false, text: "Send money", attachments: ["a.pdf", "b.jpg"] })).toBe(
      "Reply by email from an address not on the partner's account (who@example.com): Send money [2 files: a.pdf, b.jpg]"
    )
    expect(replySummary({ sender: null, sender_known: false, text: "", attachments: [] })).toBe(
      "Reply by email from an address not on the partner's account (no address): (no text)"
    )
    expect(replySummary({ sender: "asha@example.com", sender_known: true, text: "", attachments: ["bill.pdf"] })).toBe(
      "The partner replied by email: (no text, only files) [1 file: bill.pdf]"
    )
    expect(replySummary({ sender: "a@example.com", sender_known: true, text: "x".repeat(900), attachments: [] })).toHaveLength(500)
  })

  it("is keyed once by the email's own Message-ID, whatever the case or brackets", () => {
    expect(replyMessageKey({ id: "inb_email_01FAKE", message_id: "<ABC.123@Mail.Example.com>" })).toBe("mid:abc.123@mail.example.com")
    expect(replyMessageKey({ id: "inb_email_01FAKE", message_id: "abc.123@mail.example.com" })).toBe("mid:abc.123@mail.example.com")
    expect(replyMessageKey({ id: "inb_email_01FAKE", message_id: null })).toBe("row:inb_email_01FAKE")
    expect(replyMessageKey({ id: "inb_email_01FAKE", message_id: "  " })).toBe("row:inb_email_01FAKE")
  })
})

describe("saving the reply", () => {
  const ORDER = "inv_order_01FAKE0000000000000AB12CD"
  const LINK = { id: "iolink_01FAKE", inventory_order_id: ORDER, partner_id: "partner_01FAKE", order_ref: "AB12CD", emailed_to: ["Asha@example.com"] }

  /** A container of stand-ins that records every write. */
  const world = (email: Record<string, any>, opts: { links?: any[]; createThrows?: any; admins?: string[] } = {}) => {
    const writes: { what: string; data: any }[] = []
    const row = { id: "inb_email_01FAKE", received_at: new Date("2027-01-01T05:00:00Z"), action_type: null, ...email }
    const links = opts.links ?? [LINK]
    const emails = {
      retrieveInboundEmail: jest.fn(async () => row),
      updateInboundEmails: jest.fn(async (d: any) => void writes.push({ what: "email", data: d })),
    }
    const orders = {
      listPartnerOrderLinks: jest.fn(async (f: any) =>
        links.filter((l) => (f.order_ref ? l.order_ref === f.order_ref : (f.token_hash as string[]).includes(l.token_hash)))
      ),
      createInventoryOrderActivities: jest.fn(async (d: any) => {
        if (opts.createThrows) throw opts.createThrows
        writes.push({ what: "activity", data: d })
        return { id: "inv_ord_act_01FAKE" }
      }),
    }
    const notifications = { createNotifications: jest.fn(async (d: any) => void writes.push({ what: "bell", data: d })) }
    const link = { create: jest.fn(async (d: any) => void writes.push({ what: "link", data: d })) }
    const query = { graph: jest.fn(async () => ({ data: [{ id: "partner_01FAKE", admins: (opts.admins ?? []).map((e) => ({ email: e })) }] })) }
    const registry: Record<string, any> = { inbound_emails: emails, inventory_orders: orders, notification: notifications, link, query }
    const container = {
      resolve: (key: string) => {
        if (!(key in registry)) throw new Error(`nothing under ${key}`)
        return registry[key]
      },
    }
    return { container, writes, orders, emails, notifications }
  }

  const reply = {
    from_address: "Asha Test <asha@example.com>",
    to_addresses: ["orders@example.com"],
    subject: "Re: New order from Jaal Yantra Textiles: AB12CD",
    text_body: "We are 2 m short.\n\nOn Fri, 1 Jan 2027 at 10:00, Jaal Yantra <updates@example.com> wrote:\n> Hello Asha,",
    html_body: "",
    message_id: "<r1@mail.example.com>",
    metadata: { attachment_names: ["bill.pdf"] },
  }

  it("writes one row, links the email, marks it done and rings one bell; nothing else is touched", async () => {
    const w = world(reply)
    const result = await savePartnerOrderReply(w.container, "inb_email_01FAKE")
    expect(result).toEqual({ outcome: "saved", inventory_order_id: ORDER, activity_id: "inv_ord_act_01FAKE", sender_known: true })
    expect(w.writes.map((x) => x.what)).toEqual(["activity", "link", "email", "bell"])
    expect(w.writes[0].data).toEqual({
      inventory_order_id: ORDER,
      activity_type: "system",
      kind: "partner_email_reply",
      actor_type: "partner",
      partner_id: "partner_01FAKE",
      channel: "email",
      message_id: "mid:r1@mail.example.com",
      recipient: null,
      summary: "The partner replied by email: We are 2 m short. [1 file: bill.pdf]",
      payload: {
        inbound_email_id: "inb_email_01FAKE",
        from: "asha@example.com",
        sender_known: true,
        subject: "Re: New order from Jaal Yantra Textiles: AB12CD",
        order_ref: "AB12CD",
        text: "We are 2 m short.",
        attachments: ["bill.pdf"],
      },
      occurred_at: new Date("2027-01-01T05:00:00Z"),
    })
    expect(w.writes[2].data).toMatchObject({ status: "processed", action_type: "log_inventory_order_update", action_result: { inventory_order_id: ORDER, activity_id: "inv_ord_act_01FAKE" } })
    expect(w.writes[3].data).toEqual([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: {
          title: "A partner replied to an order email",
          description: "Order AB12CD: The partner replied by email: We are 2 m short. [1 file: bill.pdf]",
        },
      },
    ])
    // The only things the order module was asked for: the link rows, and one new timeline row.
    expect(Object.keys(w.orders)).toEqual(["listPartnerOrderLinks", "createInventoryOrderActivities"])
  })

  it("shows a reply from an address that is not the partner's, marked, and not as the partner", async () => {
    const w = world({ ...reply, from_address: "stranger@example.com" })
    const result = await savePartnerOrderReply(w.container, "inb_email_01FAKE")
    expect(result).toMatchObject({ outcome: "saved", sender_known: false })
    expect(w.writes[0].data).toMatchObject({
      actor_type: "system",
      partner_id: null,
      summary: "Reply by email from an address not on the partner's account (stranger@example.com): We are 2 m short. [1 file: bill.pdf]",
    })
    expect(w.writes[0].data.payload).toMatchObject({ from: "stranger@example.com", sender_known: false })
    // A login of the partner that the order email did not go to is still the partner's.
    const login = world({ ...reply, from_address: "second@example.com" }, { admins: ["Second@Example.com"] })
    expect(await savePartnerOrderReply(login.container, "inb_email_01FAKE")).toMatchObject({ sender_known: true })
    // A display name that is the partner's address proves nothing.
    const spoof = world({ ...reply, from_address: '"asha@example.com" <stranger@example.com>' })
    expect(await savePartnerOrderReply(spoof.container, "inb_email_01FAKE")).toMatchObject({ sender_known: false })
  })

  it("the address wins over the subject, and a quoted link finds the order when both are gone", async () => {
    const other = { ...LINK, id: "iolink_02FAKE", inventory_order_id: "inv_order_02FAKE", order_ref: "ZZ99ZZ" }
    const byAddress = world({ ...reply, to_addresses: ["orders+zz99zz@example.com"] }, { links: [LINK, other] })
    expect(await savePartnerOrderReply(byAddress.container, "inb_email_01FAKE")).toMatchObject({ inventory_order_id: "inv_order_02FAKE" })

    const token = mintPartnerOrderToken()
    const byLink = world(
      { ...reply, subject: "cotton", text_body: `ok\n> https://partner.example.com/order-link/${token.raw}` },
      { links: [{ ...LINK, token_hash: token.hash }, other] }
    )
    expect(await savePartnerOrderReply(byLink.container, "inb_email_01FAKE")).toMatchObject({ outcome: "saved", inventory_order_id: ORDER })
    expect(byLink.writes[0].data.payload.order_ref).toBe("AB12CD")
  })

  it("saves nothing for a number no order carries, or that two orders carry, and says why on the email", async () => {
    const none = world(reply, { links: [] })
    expect(await savePartnerOrderReply(none.container, "inb_email_01FAKE")).toEqual({ outcome: "no_order", order_ref: "AB12CD" })
    expect(none.writes).toEqual([{ what: "email", data: { id: "inb_email_01FAKE", error_message: "Reply to an order email: no order carries the number AB12CD." } }])

    const two = world(reply, { links: [LINK, { ...LINK, id: "iolink_02FAKE", inventory_order_id: "inv_order_02FAKE" }] })
    expect(await savePartnerOrderReply(two.container, "inb_email_01FAKE")).toEqual({
      outcome: "several_orders",
      order_ref: "AB12CD",
      inventory_order_ids: [ORDER, "inv_order_02FAKE"],
    })
    expect(two.writes.map((x) => x.what)).toEqual(["email"])
  })

  it("leaves every other email alone", async () => {
    const w = world({ ...reply, subject: "Order JH27228 confirmed" })
    expect(await savePartnerOrderReply(w.container, "inb_email_01FAKE")).toEqual({ outcome: "not_a_reply" })
    expect(w.writes).toEqual([])
    expect(w.orders.listPartnerOrderLinks).not.toHaveBeenCalled()
  })

  it("saves once: an email already saved, and the same email stored twice, add nothing", async () => {
    const done = world({ ...reply, action_type: "log_inventory_order_update", action_result: { inventory_order_id: ORDER } })
    expect(await savePartnerOrderReply(done.container, "inb_email_01FAKE")).toEqual({ outcome: "already_saved", inventory_order_id: ORDER })
    expect(done.writes).toEqual([])

    // The database's unique index refuses the second row for one Message-ID.
    const twice = world(reply, { createThrows: Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" }) })
    expect(await savePartnerOrderReply(twice.container, "inb_email_01FAKE")).toEqual({ outcome: "already_saved", inventory_order_id: ORDER })
    expect(twice.writes.map((x) => x.what)).toEqual(["email"])
    expect(twice.writes[0].data.action_result).toEqual({ inventory_order_id: ORDER, activity_id: null, duplicate_delivery: true })
    expect(twice.notifications.createNotifications).not.toHaveBeenCalled()

    // Any other failure is not swallowed.
    const broken = world(reply, { createThrows: new Error("connection lost") })
    await expect(savePartnerOrderReply(broken.container, "inb_email_01FAKE")).rejects.toThrow("connection lost")
  })
})
