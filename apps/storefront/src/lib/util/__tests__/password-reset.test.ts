import { describe, expect, it } from "vitest"

import {
  MIN_PASSWORD_LENGTH,
  RESET_REQUEST_SENT_MESSAGE,
  checkNewPassword,
  describeResetError,
  needsNewLink,
  readResetLink,
} from "../password-reset"

describe("forgotten password helpers", () => {
  it("reads the token and email from the emailed link", () => {
    expect(readResetLink({ token: " tok.en ", email: " Buyer@Example.com " })).toEqual({
      token: "tok.en",
      email: "buyer@example.com",
    })
    // A repeated query key arrives as a list: the first value is the link's.
    expect(readResetLink({ token: ["a", "b"], email: ["x@y.co"] })).toEqual({
      token: "a",
      email: "x@y.co",
    })
  })

  it("treats a link with no token or no email as incomplete", () => {
    expect(readResetLink({})).toBeNull()
    expect(readResetLink({ token: "tok" })).toBeNull()
    expect(readResetLink({ email: "x@y.co" })).toBeNull()
    expect(readResetLink({ token: "  ", email: "x@y.co" })).toBeNull()
  })

  it("wants the new password long enough and typed the same twice", () => {
    const ok = "a".repeat(MIN_PASSWORD_LENGTH)
    expect(checkNewPassword(ok, ok)).toBeNull()
    expect(checkNewPassword("short", "short")).toBe("password_too_short")
    expect(checkNewPassword(ok, ok + "x")).toBe("passwords_differ")
  })

  it("says plainly when a link is expired or used, and that a new one is needed", () => {
    expect(describeResetError("link_expired")).toMatch(/expired or was already used/)
    expect(describeResetError("link_missing")).toMatch(/incomplete/)
    expect(needsNewLink("link_expired")).toBe(true)
    expect(needsNewLink("link_missing")).toBe(true)
    expect(needsNewLink("passwords_differ")).toBe(false)
    expect(describeResetError("nonsense")).toBe("Something went wrong. Try again.")
  })

  it("answers a request the same way for every email", () => {
    // One fixed sentence, with no email in it and no word on whether an
    // account exists.
    expect(RESET_REQUEST_SENT_MESSAGE).toMatch(/^If that email has an account/)
  })
})
