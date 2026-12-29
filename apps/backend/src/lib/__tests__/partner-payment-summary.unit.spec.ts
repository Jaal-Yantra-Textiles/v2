import { paymentAccountSummary } from "../partner-payment-summary"

const PAYU = { provider_id: "pp_payu_payu", credentials: { merchant_key: "mk_invented", merchant_salt_sealed: "sealed", mode: "live" } }
const run = async (rows: any[], env = {}) => {
  const list = jest.fn(async () => rows)
  const res = await paymentAccountSummary({ listPartnerPaymentConfigs: list }, "partner_a", env)
  expect(list).toHaveBeenCalledWith({ partner_id: "partner_a", is_active: true })
  expect(JSON.stringify(res)).not.toMatch(/mk_invented|sealed|acct_/)
  return res
}
const saved = process.env.JYT_INSTANCE_PROFILE
afterEach(() => {
  if (saved === undefined) delete process.env.JYT_INSTANCE_PROFILE
  else process.env.JYT_INSTANCE_PROFILE = saved
})

describe("what the Providers screen says about payments", () => {
  it("reads the real payment accounts", async () => {
    delete process.env.JYT_INSTANCE_PROFILE
    expect(await run([])).toMatchObject({ mode: "default", status: "default" })
    expect(await run([PAYU])).toMatchObject({ mode: "own", status: "own", accounts: [{ name: "PayU", ready: true, mode: "live" }] })
    expect(await run([{ ...PAYU, credentials: { merchant_key: "mk_invented" } }])).toMatchObject({ mode: "default", status: "needs_attention" })
    const stripe = { provider_id: "pp_stripe_stripe", connect_account_id: "acct_x" }
    expect(await run([{ ...stripe, connect_charges_enabled: true }])).toMatchObject({ status: "own" })
    expect(await run([{ ...stripe, connect_charges_enabled: false }])).toMatchObject({ mode: "default", status: "needs_attention" })
    // One works, one is half done: money goes to the working one, and we say so.
    expect(await run([PAYU, { ...stripe, connect_charges_enabled: false }])).toMatchObject({ mode: "own", status: "needs_attention" })
  })
  it("a dedicated server without JYT's link has no payments until set up", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    expect((await run([])).status).toBe("not_set_up")
    expect((await run([], { JYT_LINK_PRIVATE_KEY: "x" })).status).toBe("default")
  })
})
