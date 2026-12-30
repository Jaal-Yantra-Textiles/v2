import { interpretVerifyPayment } from "../../../api/store/payu/lib/verify-payment"
import { askProvider, payuState } from "../open-payment-state"

const details = (status: unknown) => ({ transaction_details: { t1: { status } } })

describe("what PayU's answer means for an open payment", () => {
  it.each([
    ["nobody tried", { status: 0, ...details("Not Found") }, "unpaid"],
    ["the card was refused", { status: 1, ...details("failure") }, "unpaid"],
    ["the buyer went back", { status: 1, ...details("userCancelled") }, "unpaid"],
    ["the page was left", { status: 1, ...details("bounced") }, "unpaid"],
    ["paid", { status: 1, ...details("success") }, "paid"],
    ["still going", { status: 1, ...details("pending") }, "unsure"],
    ["in progress", { status: 1, ...details("in progress") }, "unsure"],
    ["lost at the bank", { status: 1, ...details("dropped") }, "unsure"],
    ["a word we do not know", { status: 1, ...details("held") }, "unsure"],
    ["the answer is about another payment", { status: 0, transaction_details: { t2: { status: "Not Found" } } }, "unsure"],
    ["our key was refused", { status: 0, msg: "Invalid Hash." }, "unsure"],
    ["not even JSON", {}, "unsure"],
  ])("%s", (_what, json, want) => {
    expect(payuState(interpretVerifyPayment(json, "t1"), "t1")).toBe(want)
  })
})

it("a provider we cannot ask is never taken for unpaid", async () => {
  const container: any = { resolve: () => ({ warn: () => undefined }) }
  expect(await askProvider(container, { id: "s", provider_id: "pp_bitcoin_btc", data: {} })).toBe("unsure")
  expect(await askProvider(container, { id: "s", provider_id: "pp_stripe_stripe", data: {} })).toBe("unsure")
  expect(await askProvider(container, { id: "s", provider_id: "pp_system_default", data: { external_payment: {} } })).toBe("paid")
  expect(await askProvider(container, { id: "s", provider_id: "pp_system_default", data: {} })).toBe("unpaid")
})
