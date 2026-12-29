import { firstDesignPhoto, usableWhatsAppPhoto } from "../../../lib/design-photo"
import { asksWhichJob, buttonsFor, jobRefOfMessage, stageOf, tapIsStale } from "../which-run"

describe("asksWhichJob", () => {
  it.each([
    "kaunsa?", "Konsa kaam", "which one", "Which one?", "kya?", "Kya", "kaun sa design hai", "kon sa kaam ji", "what is this",
    "which order is this?", "kis kaam ka", "कौन सा?", "कौनसा काम है", "क्या?",
  ])("%s → yes", (t) => expect(asksWhichJob(t)).toBe(true))

  it.each([
    "", "?", "ok", "haan", "4", "95 rejected 5", "yes 1043", "help", "runs", "kya kaam pending hai", "Mera koi kaam pending h kya?",
    "what is my payment", "kya hua payment ka", "complete prod_run_1 4", "status prod_run_1", "which day is pickup",
    "kaunsa colour use karna hai", "kaam ho gaya", "design", "decline",
  ])("%s → no", (t) => expect(asksWhichJob(t)).toBe(false))
})

describe("jobRefOfMessage", () => {
  it("reads the run or the work order a message was about", () => {
    expect(jobRefOfMessage({ context_type: "production_run", context_id: "prod_run_A:reminder:2026-12-29" })).toEqual({ run_ids: ["prod_run_A"] })
    expect(jobRefOfMessage({ context_type: "work_order", context_id: "wo_1:reminder:idle:2026-12-29" })).toEqual({ work_order_id: "wo_1", kind: "idle" })
    expect(jobRefOfMessage({ context_type: "work_order", context_id: "wo_1:final_start:p1" })).toEqual({ work_order_id: "wo_1", kind: "not_started" })
    expect(jobRefOfMessage({ content: "*Run:* prod_run_B done" })).toEqual({ run_ids: ["prod_run_B"] })
    expect(jobRefOfMessage({ context_type: "inventory_order", context_id: "x", content: "prod_run_B" })).toBeNull()
    expect(jobRefOfMessage({ content: "hello" })).toBeNull()
  })
})

describe("buttons follow the state", () => {
  const run = (o: any) => ({ id: "prod_run_A", status: "in_progress", ...o })
  const ids = (r: any) => buttonsFor(r).map((b) => b.reply.id.split("_")[0])
  it("offers only what can be done", () => {
    expect(ids(run({ status: "sent_to_partner" }))).toEqual(["accept", "decline"])
    expect(ids(run({}))).toEqual(["start", "view"])
    expect(ids(run({ started_at: "x" }))).toEqual(["finish", "media", "view"])
    expect(ids(run({ started_at: "x", finished_at: "x" }))).toEqual(["complete", "view"])
    expect(ids(run({ status: "completed" }))).toEqual([])
    expect(stageOf(run({ status: "awaiting_reassignment" }))).toBe("closed")
    for (const o of [{ status: "sent_to_partner" }, {}, { started_at: "x" }, { finished_at: "x" }]) {
      for (const b of buttonsFor(run(o))) expect(b.reply.title.length).toBeLessThanOrEqual(20)
    }
  })
  it("knows a tap that comes too late", () => {
    expect(tapIsStale("start", run({}))).toBe(false)
    expect(tapIsStale("start", run({ started_at: "x" }))).toBe(true)
    expect(tapIsStale("accept", run({ accepted_at: "x" }))).toBe(true)
    expect(tapIsStale("finish", run({ started_at: "x" }))).toBe(false)
    expect(tapIsStale("complete", run({ status: "completed" }))).toBe(true)
  })
})

describe("the design's photo", () => {
  const real = global.fetch
  afterEach(() => { global.fetch = real })
  const serve = (bytes: number[], size = bytes.length, ok = true) => {
    const buf = new Uint8Array(size); buf.set(bytes)
    global.fetch = jest.fn(async () => ({ ok, arrayBuffer: async () => buf.buffer })) as any
  }
  it("takes the thumbnail, then the filed photos", () => {
    expect(firstDesignPhoto({ thumbnail_url: "https://a/x.png" })).toBe("https://a/x.png")
    expect(firstDesignPhoto({ thumbnail_url: " ", media_files: [{ url: "https://a/y.jpg" }] })).toBe("https://a/y.jpg")
    expect(firstDesignPhoto({ moodboard: { elements: [] } })).toBeNull()
  })
  it("sends a resized JPEG, and nothing it has not checked", async () => {
    const url = "https://automatic.jaalyantra.com/big.png"
    serve([0xff, 0xd8, 0xff])
    expect(await usableWhatsAppPhoto(url)).toBe("https://automatic.jaalyantra.com/cdn-cgi/image/width=1600,fit=scale-down,quality=80,format=jpeg/big.png")
    serve([0x89, 0x50]); expect(await usableWhatsAppPhoto(url)).toBeNull()
    serve([0xff, 0xd8], 6 * 1024 * 1024); expect(await usableWhatsAppPhoto(url)).toBeNull()
    serve([0xff, 0xd8], 2, false); expect(await usableWhatsAppPhoto(url)).toBeNull()
    serve([0xff, 0xd8]); expect(await usableWhatsAppPhoto("https://elsewhere.com/a.jpg")).toBeNull()
    expect(await usableWhatsAppPhoto(null)).toBeNull()
  })
})
