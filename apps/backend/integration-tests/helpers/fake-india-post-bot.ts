import http from "http"

/**
 * A stand-in for the India Post booking bot, on 127.0.0.1. Tests must never
 * reach the real one: every run there touches JYT's account.
 */
export async function startFakeIndiaPostBot() {
  let count = 0
  const jobs = new Map<string, any>()
  const bot = {
    /** Every booking asked for, in order. */
    asked: [] as any[],
    /** How the next jobs end. */
    total: 322.5,
    end: "done" as "done" | "failed_before_cart" | "failed_after_cart" | "running" | "lost",
    /** Answer the booking request itself with this status instead of 202. */
    refuse: null as number | null,
    url: "",
    reset() {
      bot.asked = []
      bot.total = 322.5
      bot.end = "done"
      bot.refuse = null
    },
    stop: () => new Promise((r) => server.close(r)),
  }
  const server = http.createServer((req, res) => {
    const send = (status: number, body: any) => {
      res.writeHead(status, { "content-type": "application/json" })
      res.end(JSON.stringify(body))
    }
    if (req.method === "GET") {
      const job = jobs.get(req.url!.split("/").pop()!)
      return job ? send(200, job) : send(404, {})
    }
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      if (req.headers["x-api-key"] !== "test-key") return send(401, { error: "unauthorized" })
      const body = JSON.parse(raw)
      bot.asked.push(body)
      if (bot.refuse) return send(bot.refuse, { error: "refused" })
      const id = `job_${++count}_${Date.now()}`
      const barcode = `XX${String(Date.now() * 100 + count).slice(-9)}IN`
      if (bot.end === "done") {
        jobs.set(id, {
          id,
          status: "done",
          result: {
            article: { total: bot.total, barcode, chargedWeight: body.articles[0].weightGrams },
            total: bot.total,
            cart: {},
            refs: [{ bookingRef: `CARTREF${count}X`, articleNumber: barcode }],
            paid: null,
            after: "SCREENSHOT-OF-THE-ACCOUNT",
          },
        })
      } else if (bot.end === "running") {
        jobs.set(id, { id, status: "running" })
      } else if (bot.end !== "lost") {
        const reached = bot.end === "failed_after_cart"
        jobs.set(id, {
          id,
          status: "failed",
          error: reached ? "spinner never went away" : "costs more than maxTotal",
          activities: [{ activity: reached ? "addToCart" : "login", status: "ok" }],
        })
      }
      send(202, { jobId: id, runId: `run_${count}` })
    })
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  bot.url = `http://127.0.0.1:${(server.address() as any).port}`
  return bot
}
