/**
 * A partner REPLIES to the order email (lib/partner-order-reply.ts).
 *
 * The reply comes in the way mail really does: it is stored as an inbound
 * email (here through the signed inbound webhook, and as the inbox sync stores
 * it), and from that moment alone, with no flow switched on and no AI step, it
 * is on the order: once, with who sent it and what they wrote, marked when the
 * address is not the partner's, and the order itself exactly as it was.
 * Also tried: a webhook call nobody signed, the same email delivered again and
 * again, and a reply about an order that does not exist.
 * Invented names and addresses.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-order-email-reply
 */
import crypto from "crypto"

import { Modules } from "@medusajs/framework/utils"
import { Webhook } from "svix"

import { INBOUND_ORDERS_EMAIL } from "../../src/lib/email-senders"
import { INBOUND_EMAIL_MODULE } from "../../src/modules/inbound_emails"
import { SOCIALS_MODULE } from "../../src/modules/socials"
import { logInboundOrderUpdateWorkflow } from "../../src/workflows/inbound-emails/log-inbound-order-update"
import { ok, partnerOrderLinkWorld, sleep } from "../helpers/partner-order-link-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(420 * 1000)

const HOOK = "/webhooks/inbound-email/resend"
const SECRET = `whsec_${Buffer.from("a-test-signing-secret-of-32-byte").toString("base64")}`
const OTHER_SECRET = `whsec_${Buffer.from("another-signing-secret-32-bytes!").toString("base64")}`

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const inbound = () => getContainer().resolve(INBOUND_EMAIL_MODULE) as any

  const world = async () => {
    const w = await partnerOrderLinkWorld(api, getContainer)
    // The email provider's inbound door, as staff set it up in admin.
    await (getContainer().resolve(SOCIALS_MODULE) as any).createSocialPlatforms({
      name: "Test mail provider",
      category: "email",
      auth_type: "api_key",
      status: "active",
      api_config: { provider: "resend", webhook_signing_secret: SECRET },
    })
    let n = 0
    /** One "email received" event, as the provider would post it. */
    const event = (mail: { from: string; to?: string[]; subject: string; text?: string; html?: string; message_id?: string; attachments?: any[] }, emailId?: string) => {
      const id = emailId ?? `re_${Date.now()}_${++n}`
      return {
        type: "email.received",
        created_at: new Date().toISOString(),
        data: {
          email_id: id,
          created_at: new Date().toISOString(),
          from: mail.from,
          to: mail.to ?? [INBOUND_ORDERS_EMAIL],
          subject: mail.subject,
          text: mail.text ?? null,
          html: mail.html ?? "",
          message_id: mail.message_id ?? `<${id}@mail.example.com>`,
          attachments: mail.attachments ?? [],
        },
      }
    }
    /** Post an event signed as the provider signs it (or with whatever headers are given). */
    const deliver = (payload: unknown, opts: { secret?: string; at?: Date; headers?: Record<string, string> | null; id?: string; body?: string } = {}) => {
      const body = opts.body ?? JSON.stringify(payload)
      const id = opts.id ?? `msg_${crypto.randomBytes(8).toString("hex")}`
      const at = opts.at ?? new Date()
      const headers =
        opts.headers === null
          ? {}
          : opts.headers ?? {
              "svix-id": id,
              "svix-timestamp": String(Math.floor(at.getTime() / 1000)),
              "svix-signature": new Webhook(opts.secret ?? SECRET).sign(id, at, JSON.stringify(payload)),
            }
      return api.post(HOOK, body, { ...ok, headers: { "Content-Type": "application/json", ...headers }, transformRequest: [(d: any) => d] })
    }
    const stored = (filter: Record<string, any> = {}): Promise<any[]> => inbound().listInboundEmails(filter, { take: null, order: { created_at: "ASC" } })
    const replies = (orderId: string) => w.timeline(orderId, "partner_email_reply")
    /** Wait until `read` answers something `done` accepts (the webhook answers before it has stored the email). */
    const until = async <T>(read: () => Promise<T>, done: (v: T) => boolean): Promise<T> => {
      let last = await read()
      for (let i = 0; i < 80 && !done(last); i++) {
        await sleep(250)
        last = await read()
      }
      return last
    }
    const bells = async (): Promise<any[]> => {
      const rows: any[] = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" }, { take: null })
      return rows.filter((r) => r.data?.title === "A partner replied to an order email")
    }
    return { ...w, event, deliver, stored, replies, until, bells }
  }

  it("a reply is on the order the moment it is stored: once, with its sender and words, and the order as it was", async () => {
    const w = await world()
    const o = await w.sentOrder()
    const other = await w.sentOrder()

    // The order email tells the partner's mail program where a reply goes: the mailbox that is read.
    expect(o.mail.data._template_reply_to).toBe(INBOUND_ORDERS_EMAIL)
    expect(o.mail.data._template_subject).toBe(`New order from Jaal Yantra Textiles: ${o.ref}`)

    const before = await w.facts(o.orderId)
    const reply = w.event({
      from: `Asha Test <${w.partner.email.toUpperCase()}>`,
      subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}`,
      text: `We are 2 m short on the cotton.\nPlease CANCEL the order or confirm 8 m.\n\nOn Fri, 1 Jan 2027 at 10:00, Jaal Yantra Textiles <updates@example.com> wrote:\n> Hello Asha,\n> We would like to order these from you:\n> ${o.mail.data.order_url}`,
      attachments: [
        { id: "att_1", filename: "bill.pdf", content_type: "application/pdf", content_disposition: "attachment" },
        { id: "att_2", filename: "logo.png", content_type: "image/png", content_disposition: "inline" },
      ],
    })
    const res = await w.deliver(reply)
    expect(res.status).toBe(200)

    const rows = await w.until(() => w.replies(o.orderId), (r) => r.length > 0)
    expect(rows).toHaveLength(1)
    const [emailRow] = await w.stored({ folder: "resend_inbound" })
    expect(rows[0]).toMatchObject({
      activity_type: "system",
      kind: "partner_email_reply",
      actor_type: "partner",
      partner_id: w.partner.id,
      channel: "email",
      summary: "The partner replied by email: We are 2 m short on the cotton. Please CANCEL the order or confirm 8 m. [1 file: bill.pdf]",
      payload: {
        inbound_email_id: emailRow.id,
        from: w.partner.email,
        sender_known: true,
        order_ref: o.ref,
        text: "We are 2 m short on the cotton.\nPlease CANCEL the order or confirm 8 m.",
        attachments: ["bill.pdf"],
      },
    })
    // The email is marked done and tied to the order; the inbox shows it as handled.
    const done = await w.until(() => inbound().retrieveInboundEmail(emailRow.id), (e: any) => e.status === "processed")
    expect(done).toMatchObject({ status: "processed", action_type: "log_inventory_order_update", action_result: { inventory_order_id: o.orderId, activity_id: rows[0].id }, error_message: null })

    // 🔴 The words "CANCEL the order" changed nothing: a reply is a note for a person.
    expect(await w.facts(o.orderId)).toEqual(before)
    expect(await w.replies(other.orderId)).toEqual([])
    expect(await w.status(other.orderId)).toBe("Pending")
    // The link in the email still works after the reply.
    expect((await w.view(o.token)).data.link.order.can).toEqual({ confirm: true, cancel: true, ship: false })

    // Staff: one bell, and the row on the order's own admin address.
    const bell = await w.until(w.bells, (b) => b.length > 0)
    expect(bell).toHaveLength(1)
    expect(bell[0].data.description).toBe(`Order ${o.ref}: The partner replied by email: We are 2 m short on the cotton. Please CANCEL the order or confirm 8 m. [1 file: bill.pdf]`)
    const onAdmin = await api.get(`/admin/inventory-orders/${o.orderId}/activities?kind=partner_email_reply`, { ...w.admin, ...ok })
    expect([onAdmin.status, onAdmin.data.count, onAdmin.data.activities[0].id]).toEqual([200, 1, rows[0].id])
    const all = await api.get(`/admin/inventory-orders/${o.orderId}/activities`, { ...w.admin, ...ok })
    expect(all.data.count).toBeGreaterThan(1)
    // The partner's link shows none of it: a reply is for our team.
    expect(JSON.stringify((await w.view(o.token)).data)).not.toContain("short on the cotton")

    // ── The same email again, every way it can come again ──
    const emailId = reply.data.email_id
    expect((await w.deliver(reply)).status).toBe(200) // the provider retries
    expect((await w.deliver(reply, { id: "msg_fixed" })).status).toBe(200)
    expect((await w.deliver(reply, { id: "msg_fixed" })).status).toBe(200) // the very same delivery replayed
    await Promise.all([1, 2, 3].map(() => w.deliver(reply)))
    // The inbox sync stores the same message from the mailbox folder too.
    const fromSync = await inbound().createInboundEmails({
      imap_uid: "901",
      message_id: reply.data.message_id.toUpperCase(),
      from_address: w.partner.email,
      to_addresses: [INBOUND_ORDERS_EMAIL],
      subject: reply.data.subject,
      html_body: "",
      text_body: reply.data.text,
      folder: "JYT_INBOUND_ORDERS",
      received_at: new Date(),
      status: "received",
    })
    const second = await w.until(() => inbound().retrieveInboundEmail(fromSync.id), (e: any) => e.status === "processed")
    expect(second.action_result).toEqual({ inventory_order_id: o.orderId, activity_id: null, duplicate_delivery: true })
    // The flow's door (the workflow the "Inbound Order Updates" flow runs) finds it saved.
    for (const id of [emailRow.id, fromSync.id]) {
      const { result } = await logInboundOrderUpdateWorkflow(getContainer()).run({ input: { inbound_email_id: id, extracted: { order_number: "JH00000", summary: "AI words" } } })
      expect(result).toEqual({ outcome: "already_logged", inventory_order_id: o.orderId })
    }
    await sleep(1500)
    expect(await w.stored({ folder: "resend_inbound", imap_uid: emailId })).toHaveLength(1)
    expect(await w.replies(o.orderId)).toHaveLength(1)
    expect(await w.bells()).toHaveLength(1)
    expect(await w.facts(o.orderId)).toEqual(before)

    // A second, different reply is a second row.
    await w.deliver(w.event({ from: w.partner.email, subject: `RE: New order from Jaal Yantra Textiles: ${o.ref}`, html: "<div>Sending 8 m on Monday.</div><blockquote>Hello Asha,</blockquote>" }))
    const two = await w.until(() => w.replies(o.orderId), (r) => r.length > 1)
    expect(two.map((r) => r.payload.text).sort()).toEqual(["Sending 8 m on Monday.", "We are 2 m short on the cotton.\nPlease CANCEL the order or confirm 8 m."])
  })

  it("the sender is never trusted, and the order is found by the address, then the subject, then the quoted link", async () => {
    const w = await world()
    const a = await w.sentOrder()
    const b = await w.sentOrder()
    expect((await w.act(b.token, "confirm")).status).toBe(200)
    const factsA = await w.facts(a.orderId)
    const factsB = await w.facts(b.orderId)

    // ── A stranger who knows the order number: shown, marked, and not as the partner ──
    await w.deliver(w.event({ from: "Someone Else <stranger@example.com>", subject: `Re: New order from Jaal Yantra Textiles: ${a.ref}`, text: "Pay the advance to this new account today." }))
    const [strange] = await w.until(() => w.replies(a.orderId), (r) => r.length > 0)
    expect(strange).toMatchObject({
      actor_type: "system",
      partner_id: null,
      summary: "Reply by email from an address not on the partner's account (stranger@example.com): Pay the advance to this new account today.",
      payload: { from: "stranger@example.com", sender_known: false },
    })
    // A display name that IS the partner's address proves nothing.
    await w.deliver(w.event({ from: `"${w.partner.email}" <stranger@example.com>`, subject: `Re: New order from Jaal Yantra Textiles: ${a.ref}`, text: "It is me, really." }))
    const spoofed = (await w.until(() => w.replies(a.orderId), (r) => r.length > 1)).find((r) => r.payload.text === "It is me, really.")
    expect(spoofed.payload).toMatchObject({ from: "stranger@example.com", sender_known: false })
    expect(spoofed.actor_type).toBe("system")
    expect(await w.facts(a.orderId)).toEqual(factsA)

    // ── The address the reply was sent to carries B's number; the subject says A: the address wins ──
    await w.deliver(
      w.event({ from: w.partner.email, to: [`Orders <orders+${b.ref.toLowerCase()}@example.com>`], subject: `Re: New order from Jaal Yantra Textiles: ${a.ref}`, text: "About the second order." })
    )
    const onB = await w.until(() => w.replies(b.orderId), (r) => r.length > 0)
    expect(onB.map((r) => r.payload.text)).toEqual(["About the second order."])
    expect(await w.replies(a.orderId)).toHaveLength(2)

    // ── A new subject line: the link quoted under the reply still finds the order ──
    await w.deliver(w.event({ from: w.partner.email, subject: "cotton", text: `Only 8 m this week.\n\n> Open this order: ${a.mail.data.order_url}` }))
    const byLink = await w.until(() => w.replies(a.orderId), (r) => r.length > 2)
    expect(byLink.map((r) => r.payload.text)).toContain("Only 8 m this week.")
    // Quoting the link in a reply uses nothing of the link: it is not a press of any button.
    expect(await w.facts(a.orderId)).toEqual(factsA)
    expect(await w.facts(b.orderId)).toEqual(factsB)

    // ── A reply after the link has died is still a reply ──
    const [linkA] = await w.links(a.orderId)
    await w.orders().updatePartnerOrderLinks({ id: linkA.id, revoked_at: new Date() })
    await w.deliver(w.event({ from: w.partner.email, subject: `Re: New order from Jaal Yantra Textiles: ${a.ref}`, text: "The link stopped working." }))
    expect((await w.until(() => w.replies(a.orderId), (r) => r.length > 3)).map((r) => r.payload.text)).toContain("The link stopped working.")
    expect((await w.view(a.token)).data.link.state).toBe("revoked")
  })

  it("a reply about no order of ours, and mail that is not a reply, save nothing and break nothing", async () => {
    const w = await world()
    const o = await w.sentOrder()

    const cases = [
      w.event({ from: w.partner.email, subject: "Re: New order from Jaal Yantra Textiles: ZZZZZ9", text: "Which order is this?" }),
      w.event({ from: w.partner.email, to: ["orders+zzzzz8@example.com"], subject: "hello", text: "x" }),
      w.event({ from: w.partner.email, subject: "cotton", text: `> https://partner.example.com/order-link/${crypto.randomBytes(32).toString("base64url")}` }),
      // The order number with one more character is another number.
      w.event({ from: w.partner.email, subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}X`, text: "x" }),
      // SQL and patterns in the place of the number are just text.
      w.event({ from: w.partner.email, to: ["orders+%%%%%%@example.com", "orders+' OR 1@example.com"], subject: "Re: New order from Jaal Yantra Textiles: ______", text: "x" }),
      // Not a reply to an order email at all.
      w.event({ from: "shop@example.com", subject: "Order JH00000 confirmed", text: "Thank you for your order." }),
      // Nothing where things should be.
      { type: "email.received", data: { email_id: "re_bare" } },
      { type: "email.received", data: { email_id: "re_odd", from: { address: "a@example.com" }, to: "not-a-list", subject: ["x"], text: { a: 1 }, attachments: "none" } },
    ]
    for (const c of cases) expect((await w.deliver(c)).status).toBe(200)
    // Events that are not an email received are acknowledged and dropped.
    for (const type of ["email.sent", "email.bounced", "contact.created", undefined]) {
      expect((await w.deliver({ type, data: { email_id: `re_x_${type}`, subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}` } })).status).toBe(200)
    }
    await sleep(3000)
    expect(await w.replies(o.orderId)).toEqual([])
    expect(await w.bells()).toEqual([])
    expect(await w.status(o.orderId)).toBe("Pending")
    const rows = await w.stored({ folder: "resend_inbound" })
    // Stored for the inbox, none of them tied to an order; a number we do not know says so on the email.
    expect(rows.every((r) => r.action_type == null && r.status === "received")).toBe(true)
    const unknown = rows.find((r) => String(r.subject).includes("ZZZZZ9"))
    expect(unknown.error_message).toBe("Reply to an order email: no order carries the number ZZZZZ9.")
    expect(rows.find((r) => r.subject === "Order JH00000 confirmed").error_message ?? null).toBeNull()
    // The door still works after all of it.
    await w.deliver(w.event({ from: w.partner.email, subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}`, text: "Still here." }))
    expect(await w.until(() => w.replies(o.orderId), (r) => r.length > 0)).toHaveLength(1)
  })

  it("a webhook call that the mail provider did not sign is refused and stores nothing", async () => {
    const w = await world()
    const o = await w.sentOrder()
    const forged = w.event({ from: w.partner.email, subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}`, text: "Ship it to my new address instead." })
    const now = new Date()
    const good = { id: "msg_good", ts: String(Math.floor(now.getTime() / 1000)), sig: new Webhook(SECRET).sign("msg_good", now, JSON.stringify(forged)) }

    const attempts: [string, Parameters<typeof w.deliver>[1]][] = [
      ["no signature at all", { headers: null }],
      ["a signature header and nothing else", { headers: { "svix-signature": good.sig } }],
      ["made-up signature", { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" } }],
      ["empty signature", { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": "" } }],
      ["signed with another secret", { secret: OTHER_SECRET }],
      ["signed with the secret's text, not its key", { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": `v1,${Buffer.from(SECRET).toString("base64")}` } }],
      ["a real signature of another delivery id", { headers: { "svix-id": "msg_other", "svix-timestamp": good.ts, "svix-signature": good.sig } }],
      ["a real signature with the time moved", { headers: { "svix-id": good.id, "svix-timestamp": String(Number(good.ts) + 60), "svix-signature": good.sig } }],
      ["a real signature from last week, replayed", { at: new Date(Date.now() - 7 * 864e5) }],
      ["a real signature dated next week", { at: new Date(Date.now() + 7 * 864e5) }],
      ["a real signature over a changed body", { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": good.sig }, body: JSON.stringify(forged).replace("my new address", "another address") }],
      ["a real signature with the body re-spaced", { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": good.sig }, body: JSON.stringify(forged, null, 1) }],
    ]
    for (const [name, opts] of attempts) {
      const res = await w.deliver(forged, opts)
      expect([name, res.status]).toEqual([name, 401])
      // The refusal says nothing about the order or the secret.
      expect(JSON.stringify(res.data ?? "")).not.toMatch(new RegExp(`${o.ref}|whsec_|${o.orderId}`))
    }
    // Other methods are not a way in.
    for (const method of ["get", "put", "delete"] as const) {
      const res = await api.request({ method, url: HOOK, data: forged, ...ok })
      expect([method, res.status === 404 || res.status === 405]).toEqual([method, true])
    }
    await sleep(2000)
    expect(await w.stored({ folder: "resend_inbound" })).toEqual([])
    expect(await w.replies(o.orderId)).toEqual([])
    expect(await w.bells()).toEqual([])

    // The same event, really signed, goes in: the refusals were the signature, not the event.
    expect((await w.deliver(forged, { headers: { "svix-id": good.id, "svix-timestamp": good.ts, "svix-signature": good.sig } })).status).toBe(200)
    expect(await w.until(() => w.replies(o.orderId), (r) => r.length > 0)).toHaveLength(1)

    // With the provider's door switched off in admin, nothing is accepted, signed or not.
    const socials = getContainer().resolve(SOCIALS_MODULE) as any
    const [platform] = await socials.listSocialPlatforms({ name: "Test mail provider" })
    await socials.updateSocialPlatforms({ id: platform.id, status: "inactive" })
    const off = await w.deliver(w.event({ from: w.partner.email, subject: `Re: New order from Jaal Yantra Textiles: ${o.ref}`, text: "Anyone there?" }))
    expect(off.status).toBe(404)
    await sleep(1000)
    expect(await w.replies(o.orderId)).toHaveLength(1)
  })
})
