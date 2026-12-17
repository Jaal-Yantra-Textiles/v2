import {
  passwordToShow,
  welcomeEmailOutcome,
} from "../partner-admin/welcome-email-outcome"
import { EMAIL_SUPPRESSED_SEND_ID } from "../email-suppression-policy"
import { BOT_SUPPRESSED_SEND_ID } from "../bot-recipients"

/**
 * #1856: the "Add admin" screen said "Welcome email sent" whatever happened.
 * These are the rules the route now answers with.
 */
describe("welcomeEmailOutcome", () => {
  it("is sent when the provider gave a real message id", () => {
    expect(
      welcomeEmailOutcome({ status: "success", external_id: "re_123", provider_id: "resend" })
    ).toEqual({ status: "sent" })
  })

  it("is sent on the local provider, which returns no id", () => {
    expect(
      welcomeEmailOutcome({ status: "success", external_id: null, provider_id: "local" })
    ).toEqual({ status: "sent" })
  })

  it("is NOT sent when suppression stopped it, even though the row says success", () => {
    expect(
      welcomeEmailOutcome({ status: "success", external_id: EMAIL_SUPPRESSED_SEND_ID, provider_id: "resend" })
    ).toEqual({ status: "not_sent" })
    expect(
      welcomeEmailOutcome({ status: "success", external_id: BOT_SUPPRESSED_SEND_ID, provider_id: "resend" })
    ).toEqual({ status: "not_sent" })
  })

  it("is NOT sent when a real provider gave no id", () => {
    expect(
      welcomeEmailOutcome({ status: "success", external_id: null, provider_id: "resend" })
    ).toEqual({ status: "not_sent" })
  })

  it("is failed, with the reason, when the send threw", () => {
    expect(welcomeEmailOutcome(null, new Error("Template not found"))).toEqual({
      status: "failed",
      error: "Template not found",
    })
  })
})

describe("passwordToShow", () => {
  it("hides the password once the email carrying it went out", () => {
    expect(passwordToShow({ status: "sent" }, undefined, "gen-pw")).toBeNull()
  })

  it("shows the generated password when the email did not go out", () => {
    expect(passwordToShow({ status: "failed", error: "x" }, undefined, "gen-pw")).toBe("gen-pw")
    expect(passwordToShow({ status: "not_sent" }, "", "gen-pw")).toBe("gen-pw")
  })

  it("never echoes a password the admin typed", () => {
    expect(passwordToShow({ status: "failed", error: "x" }, "typed-pw", "typed-pw")).toBeNull()
  })
})
