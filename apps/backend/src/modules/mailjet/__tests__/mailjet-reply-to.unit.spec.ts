/**
 * Replies to a dedicated store's emails must reach the shop. The send path puts
 * the shop's address in `_template_reply_to`; Resend used it, Mailjet did not.
 */
const mailjetRequest = jest.fn().mockResolvedValue({
  body: { Messages: [{ Status: "success", To: [{ MessageID: 1 }] }] },
})
jest.mock("node-mailjet", () => ({
  __esModule: true,
  default: {
    apiConnect: jest.fn().mockImplementation(() => ({
      post: jest.fn().mockReturnValue({ request: mailjetRequest }),
    })),
  },
}))

import MailjetService, { mailjetAddress } from "../service"

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), log: jest.fn() } as any
const svc = () =>
  new (MailjetService as any)(
    { logger, email_suppression: { listEmailSuppressions: jest.fn(async () => []) } },
    { api_key: "k", secret_key: "s", from_email: "orders@shop.test", from_name: "A Shop", channels: ["email"] }
  )

const sentMessage = () => mailjetRequest.mock.calls[0][0].Messages[0]

describe("Mailjet reply-to", () => {
  beforeEach(() => jest.clearAllMocks())

  it("sends ReplyTo when the template names one (a shop's email)", async () => {
    await svc().send({
      to: "buyer@example.com",
      template: "order-shipment-created",
      data: {
        _template_processed: true,
        _template_html_content: "<p>hi</p>",
        _template_subject: "Shipped",
        _template_from: "",
        _template_reply_to: "A Shop <hello@a-shop.test>",
      },
    })
    expect(sentMessage().ReplyTo).toEqual({ Email: "hello@a-shop.test", Name: "A Shop" })
    expect(sentMessage().From).toEqual({ Email: "orders@shop.test", Name: "A Shop" })
  })

  it("sends no ReplyTo when none is named", async () => {
    await svc().send({ to: "buyer@example.com", template: "newsletter", data: { html: "<p>x</p>" } })
    expect(sentMessage().ReplyTo).toBeUndefined()
  })

  it("splits a 'Name <address>' template sender instead of putting it all in Email", async () => {
    await svc().send({
      to: "buyer@example.com",
      template: "t",
      data: { _template_processed: true, _template_html_content: "<p>x</p>", _template_from: "Sila You <updates@sila.you>" },
    })
    expect(sentMessage().From).toEqual({ Email: "updates@sila.you", Name: "Sila You" })
  })

  it("mailjetAddress handles the plain and quoted forms", () => {
    expect(mailjetAddress("a@b.test")).toEqual({ Email: "a@b.test" })
    expect(mailjetAddress("a@b.test", "Fallback")).toEqual({ Email: "a@b.test", Name: "Fallback" })
    expect(mailjetAddress('"Shop, Ltd" <s@b.test>', "Fallback")).toEqual({ Email: "s@b.test", Name: "Shop, Ltd" })
    expect(mailjetAddress("<s@b.test>", "Fallback")).toEqual({ Email: "s@b.test", Name: "Fallback" })
  })
})
