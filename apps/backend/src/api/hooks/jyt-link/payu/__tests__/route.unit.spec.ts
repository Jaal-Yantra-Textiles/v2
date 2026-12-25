import { generateKeyPairSync } from "node:crypto"
import { PaymentWebhookEvents } from "@medusajs/framework/utils"

import { POST } from "../route"
import { __resetNotices, signInstanceNotice } from "../../../../../lib/jyt-link-notice"

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}
const JYT = pair()
const LINK = pair()
const SILA = { audience: "sila-api.example.com", partner_id: "ptr_sila" }

const call = async (body: any) => {
  const emit = jest.fn()
  const req: any = { body, scope: { resolve: () => ({ emit }) } }
  const res: any = { statusCode: 200, body: null }
  res.status = (s: number) => ((res.statusCode = s), res)
  res.json = (b: any) => ((res.body = b), res)
  await POST(req, res)
  return { res, emit }
}

const ENV = { ...process.env }
beforeEach(() => {
  __resetNotices()
  process.env = { ...ENV }
  process.env.INSTANCE_PASS_PRIVATE_KEY = JYT.priv
  process.env.JYT_PASS_PUBLIC_KEY = JYT.pub
  process.env.JYT_INSTANCE_AUDIENCE = SILA.audience
  process.env.JYT_LINK_PARTNER_ID = SILA.partner_id
  process.env.JYT_LINK_PRIVATE_KEY = LINK.priv
})
afterAll(() => {
  process.env = ENV
})

describe("POST /hooks/jyt-link/payu (instance)", () => {
  it("a valid notice raises Medusa's payment webhook with ONLY the txnid", async () => {
    const token = signInstanceNotice({ instance: SILA, kind: "payu", txnid: "jl1" })
    const { res, emit } = await call({ token, status: "success", session_id: "payses_evil" })
    expect(res.statusCode).toBe(200)
    expect(emit).toHaveBeenCalledWith(
      {
        name: PaymentWebhookEvents.WebhookReceived,
        data: { provider: "jyt-link-payu_jyt-link-payu", payload: { data: { txnid: "jl1" }, rawData: "", headers: {} } },
      },
      expect.anything()
    )
  })

  it("an unsigned / forged / replayed notice is refused and raises nothing", async () => {
    expect((await call({ txnid: "jl1" })).res.statusCode).toBe(401)
    const forged = signInstanceNotice({ instance: SILA, kind: "payu", txnid: "jl1" })
    process.env.JYT_PASS_PUBLIC_KEY = pair().pub
    const r = await call({ token: forged })
    expect(r.res.statusCode).toBe(401)
    expect(r.emit).not.toHaveBeenCalled()
    process.env.JYT_PASS_PUBLIC_KEY = JYT.pub
    const t = signInstanceNotice({ instance: SILA, kind: "payu", txnid: "jl1" })
    expect((await call({ token: t })).res.statusCode).toBe(200)
    expect((await call({ token: t })).res.statusCode).toBe(401)
  })

  it("does not exist where the link is not set up (JYT itself)", async () => {
    delete process.env.JYT_LINK_PRIVATE_KEY
    const token = signInstanceNotice({ instance: SILA, kind: "payu", txnid: "jl1" })
    expect((await call({ token })).res.statusCode).toBe(404)
  })
})
