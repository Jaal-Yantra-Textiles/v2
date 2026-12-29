import { DESIGN_MODULE } from "../../src/modules/designs"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { produceDesignsAsWorkOrder } from "../../src/workflows/designs/produce-designs-as-work-order"
import { sendFinalStartReminder } from "../../src/workflows/production-runs/lib/final-start-reminder"
import { handleIncomingMessage } from "../../src/workflows/whatsapp/whatsapp-message-handler"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

/** #1232 — "kaunsa?" is answered with the job, from our records, with no AI chat. */
jest.setTimeout(240_000)
const RESIZED = "https://automatic.jaalyantra.com/cdn-cgi/image/width=1600,fit=scale-down,quality=80,format=jpeg/kurta.png"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let out: Array<{ via: string; to: string; args: any[]; id: string }> = []
  let restore = () => {}
  let imageFails = false
  let wa: any
  let seq = 0

  const runs = () => getContainer().resolve(PRODUCTION_RUNS_MODULE) as any
  const messaging = () => getContainer().resolve(MESSAGING_MODULE) as any

  beforeEach(async () => {
    const flag = process.env.WHATSAPP_FREEFORM_CHAT_ENABLED
    delete process.env.WHATSAPP_FREEFORM_CHAT_ENABLED
    out = []
    imageFails = false
    const add = (via: string) => async (to: string, ...args: any[]) => {
      if (imageFails && (via === "image" || args[0]?.header?.type === "image")) throw new Error("(#131053) Media upload error")
      const id = `wamid.out_${Date.now()}_${++seq}`
      out.push({ via, to, args, id })
      return { messages: [{ id }] }
    }
    const { SOCIAL_PROVIDER_MODULE } = await import("../../src/modules/social-provider")
    wa = (getContainer().resolve(SOCIAL_PROVIDER_MODULE) as any).getWhatsApp(getContainer())
    const names = ["sendTextMessage", "sendTemplateMessage", "sendImageMessage", "sendInteractiveMessage", "markAsRead"]
    const keep = Object.fromEntries(names.map((n) => [n, wa[n]]))
    Object.assign(wa, {
      sendTextMessage: add("text"),
      sendTemplateMessage: add("template"),
      sendImageMessage: add("image"),
      sendInteractiveMessage: add("interactive"),
      markAsRead: async () => {},
    })
    const realFetch = global.fetch
    global.fetch = (async (url: any, init: any) =>
      String(url).startsWith("https://automatic.jaalyantra.com/")
        ? { ok: true, arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff]).buffer }
        : realFetch(url, init)) as any
    restore = () => {
      Object.assign(wa, keep)
      global.fetch = realFetch
      if (flag !== undefined) process.env.WHATSAPP_FREEFORM_CHAT_ENABLED = flag
    }
  })
  afterEach(() => restore())

  const partner = async (meta: Record<string, any> = {}) => {
    const n = ++seq
    const phone = `9181000${String(10_000 + n)}`
    const partners: any = getContainer().resolve(PARTNER_MODULE)
    const p = await partners.createPartners({ name: `Which ${n}`, handle: `which-${Date.now()}-${n}`, status: "active", whatsapp_number: phone, whatsapp_verified: true })
    await partners.createPartnerAdmins({ partner_id: p.id, email: `which-${Date.now()}-${n}@jyt.test`, first_name: "Rajesh", last_name: "K", phone, is_active: true })
    const conv = await messaging().createMessagingConversations({
      partner_id: p.id, phone_number: phone, title: "W", status: "active",
      metadata: { consent_given: true, language: "hi", onboarded: true, ...meta },
    })
    await messaging().createMessagingMessages({ conversation_id: conv.id, direction: "inbound", content: "ok", message_type: "text", status: "read" })
    return { id: p.id as string, phone, conv: conv.id as string }
  }
  const run = async (partnerId: string, name: string, over: Record<string, any> = {}) => {
    const design = await (getContainer().resolve(DESIGN_MODULE) as any).createDesigns({
      name, description: "x", status: "In_Development",
      thumbnail_url: "https://automatic.jaalyantra.com/kurta.png",
      target_completion_date: new Date("2027-01-15T06:00:00Z"),
    })
    return runs().createProductionRuns({
      design_id: design.id, partner_id: partnerId, status: "in_progress", quantity: 4,
      accepted_at: new Date(Date.now() - 6 * 86_400_000), snapshot: {}, captured_at: new Date(), ...over,
    })
  }
  const say = (p: any, over: Record<string, any>) =>
    handleIncomingMessage(getContainer(), { from: p.phone, messageId: `wamid.in_${Date.now()}_${++seq}`, type: "text", ...over } as any, wa)
  const tap = (p: any, id: string, title: string) => say(p, { type: "interactive", buttonReplyId: id, buttonReplyTitle: title })
  const remind = (r: any, p: any) => sendFinalStartReminder(getContainer(), { production_run_id: r.id, partner_id: p.id })
  /** Everything sent to them since the last look. */
  let seen = 0
  const fresh = (p: any) => {
    const mine = out.slice(seen).filter((m) => m.to === p.phone)
    seen = out.length
    return mine
  }
  beforeEach(() => { seen = 0 })
  const note = (p: any, content: string, over: Record<string, any> = {}) =>
    messaging().createMessagingMessages({ conversation_id: p.conv, direction: "outbound", sender_name: "JYT Bot", content, message_type: "text", status: "sent", wa_message_id: `wamid.note_${++seq}`, ...over })

  it("answers with photo, name, reference, pieces, due date and a Start that really starts it", async () => {
    const p = await partner()
    const r = await run(p.id, "Kurta")
    await remind(r, p)
    fresh(p)
    expect(await say(p, { text: "Kaunsa?" })).toMatchObject({ action: "which_job", runId: r.id })
    const [card, ...more] = fresh(p)
    expect(more).toHaveLength(0)
    const msg = card.args[0]
    expect(msg.header).toEqual({ type: "image", image: { link: RESIZED } })
    expect(msg.body.text).toBe(
      `Yeh kaam hai:\n*Kurta* (ref ${r.id.slice(-6).toUpperCase()})\nPieces: 4\nKab tak: 15 Jan 2027\n\nAccept ho gaya hai, shuru karna baaki hai.`
    )
    expect(msg.action.buttons.map((b: any) => b.reply.id)).toEqual([`start_${r.id}`, `view_${r.id}`])

    await tap(p, `start_${r.id}`, "▶️ Start")
    const started = await runs().retrieveProductionRun(r.id)
    expect(started.started_at).toBeTruthy()
    fresh(p)
    // The same button again: where the job stands, and nothing moves.
    expect(await tap(p, `start_${r.id}`, "▶️ Start")).toMatchObject({ action: "stale_button" })
    const [again] = fresh(p)
    expect(again.args[0].body.text).toContain("pehle hi ho chuka hai")
    expect(again.args[0].action.buttons[0].reply.id).toBe(`finish_${r.id}`)
    expect((await runs().retrieveProductionRun(r.id)).started_at).toEqual(started.started_at)
  })

  it("the quoted message wins over a later one, and several jobs get a list", async () => {
    const p = await partner()
    const a = await run(p.id, "Kurta")
    const b = await run(p.id, "Shawl")
    await remind(a, p)
    const quoted = out.filter((m) => m.to === p.phone).pop()!.id
    await remind(b, p)
    fresh(p)
    expect(await say(p, { text: "ye konsa kaam hai", replyToWaMessageId: quoted })).toMatchObject({ runId: a.id })
    fresh(p)
    expect((await say(p, { text: "which one?" })).runId).toBeUndefined()
    const [list] = fresh(p)
    expect(list.args[0].type).toBe("list")
    const rows = list.args[0].action.sections[0].rows
    expect(rows.map((x: any) => x.id).sort()).toEqual([`which_${a.id}`, `which_${b.id}`].sort())
    expect(await tap(p, `which_${b.id}`, "Shawl")).toMatchObject({ action: "which_job", runId: b.id })
    expect(fresh(p)[0].args[0].body.text).toContain("*Shawl*")
  })

  it("a bundle's reminder lists the designs it was about", async () => {
    const container = getContainer()
    await createAdminUser(container)
    await ensureHouseStoreRegion(container)
    const admin = await getAuthHeaders(api)
    const p = await partner()
    const mk = async (name: string) =>
      (await api.post("/admin/designs", { name, description: "b", design_type: "Original", status: "Approved", priority: "Medium", size_sets: [{ size_label: "M", measurements: { chest: 40 } }] }, admin)).data.design.id
    const bundle = await produceDesignsAsWorkOrder(container, [await mk("Top"), await mk("Skirt"), await mk("Scarf")], p.id)
    const [one, two, three] = bundle.run_ids
    const accepted_at = new Date(Date.now() - 6 * 86_400_000)
    await runs().updateProductionRuns([
      { id: one, status: "in_progress", accepted_at },
      { id: two, status: "in_progress", accepted_at },
      { id: three, status: "in_progress", accepted_at, started_at: new Date() },
    ])
    out = []
    expect((await remind({ id: one }, p)).sent).toBe(true)
    fresh(p)
    await say(p, { text: "kaun sa?" })
    const [list] = fresh(p)
    const rows = list.args[0].action.sections[0].rows
    expect(rows.map((x: any) => x.id).sort()).toEqual([`which_${one}`, `which_${two}`].sort())
    expect(rows[0].description).toMatch(/order #\w+/)
  })

  it("never shows or moves another partner's job", async () => {
    const p = await partner()
    const other = await partner()
    const theirs = await run(other.id, "Secret Coat")
    await remind(theirs, other)
    const quoted = out.filter((m) => m.to === other.phone).pop()!.id
    out = []; seen = 0
    // Quoting an id from another chat, and buttons carrying another's run.
    expect((await say(p, { text: "kaunsa?", replyToWaMessageId: quoted })).action).not.toBe("which_job")
    for (const a of ["which", "start", "accept", "finish"]) {
      expect(await tap(p, `${a}_${theirs.id}`, "x")).toMatchObject({ action: "job_gone" })
    }
    // Ours once, handed over since.
    const moved = await run(p.id, "Moved Shirt")
    await remind(moved, p)
    const mine = out.filter((m) => m.to === p.phone).pop()!.id
    await runs().updateProductionRuns({ id: moved.id, partner_id: other.id })
    fresh(p)
    await say(p, { text: "kaunsa?", replyToWaMessageId: mine })
    expect(fresh(p).map((m) => m.args[0])).toEqual([expect.stringContaining("ab aapke paas nahi hai")])
    expect(JSON.stringify(out.filter((m) => m.to === p.phone))).not.toContain("Secret Coat")
    expect((await runs().retrieveProductionRun(theirs.id)).started_at).toBeNull()
  })

  it("leaves the text alone when the last thing said was not about a job", async () => {
    const p = await partner()
    const r = await run(p.id, "Kurta")
    await remind(r, p)
    await note(p, "Can you send the invoice?", { sender_name: "Asha" })
    fresh(p)
    expect((await say(p, { text: "which one?" })).action).not.toBe("which_job")
    const q = await partner()
    await remind(await run(q.id, "Kurta"), q)
    await note(q, "Your inventory order", { context_type: "inventory_order", context_id: "inv_1" })
    expect((await say(q, { text: "kya?" })).action).not.toBe("which_job")
  })

  it("a reminder that failed to arrive is not what they ask about", async () => {
    const p = await partner()
    const a = await run(p.id, "Kurta")
    const b = await run(p.id, "Shawl")
    await note(p, "one", { context_type: "production_run", context_id: `${a.id}:reminder:x` })
    await note(p, "two", { context_type: "production_run", context_id: `${b.id}:reminder:x`, status: "failed" })
    expect(await say(p, { text: "kaunsa?" })).toMatchObject({ action: "which_job", runId: a.id })
  })

  it("an open weight question keeps a loose 'kya?', a quoted reminder does not", async () => {
    const p = await partner({ pending_dropship_label: { order_id: "order_x", carrier: "delhivery", asked_at: new Date().toISOString() } })
    const { pendingLabelAsk } = await import("../../src/lib/dropship-whatsapp-actions")
    const conv = await messaging().retrieveMessagingConversation(p.conv)
    expect(pendingLabelAsk(conv.metadata)).toBeTruthy()
    const r = await run(p.id, "Kurta")
    await remind(r, p)
    const quoted = out.filter((m) => m.to === p.phone).pop()!.id
    expect((await say(p, { text: "kya?" })).action).not.toBe("which_job")
    expect(await say(p, { text: "kya?", replyToWaMessageId: quoted })).toMatchObject({ action: "which_job", runId: r.id })
  })

  it("sends the card without the picture when WhatsApp refuses it", async () => {
    const p = await partner()
    const r = await run(p.id, "Kurta")
    await remind(r, p)
    fresh(p)
    imageFails = true
    await say(p, { text: "kaunsa?" })
    const [card] = fresh(p)
    expect(card.args[0].header).toBeUndefined()
    expect(card.args[0].body.text).toContain("*Kurta*")
  })
})
