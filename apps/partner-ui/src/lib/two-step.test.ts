import { describe, expect, it } from "vitest"

import { groupSecret, isCodeReady, isTwoStepRequired, signInOutcome, verifyFailure } from "./two-step"

describe("signInOutcome", () => {
  it("a plain sign-in is signed in", () => {
    expect(signInOutcome({ token: "full" })).toEqual({ kind: "signed-in", token: "full" })
    expect(signInOutcome("full")).toEqual({ kind: "signed-in", token: "full" })
  })

  it("🔴 a two-step answer is NOT signed in, even though it carries a token", () => {
    const res = signInOutcome({
      mfa_required: true,
      mfa_challenge: { id: "authmfachal_1", methods: ["totp", "recovery_code"] },
      token: "first-step-only",
    })
    expect(res).toEqual({
      kind: "two-step",
      challenge: { id: "authmfachal_1", methods: ["totp", "recovery_code"] },
      token: "first-step-only",
    })
  })

  it("🔴 a half two-step answer is an error, never a sign-in", () => {
    // Each of these still carries a token, which is exactly the temptation.
    expect(signInOutcome({ mfa_required: true, token: "t" })).toEqual({ kind: "error" })
    expect(signInOutcome({ mfa_required: true, mfa_challenge: { methods: ["totp"] }, token: "t" })).toEqual({
      kind: "error",
    })
    expect(signInOutcome({ mfa_required: true, mfa_challenge: { id: "c", methods: [] }, token: "t" })).toEqual({
      kind: "error",
    })
    expect(signInOutcome({ mfa_required: true, mfa_challenge: { id: "c", methods: ["sms"] }, token: "t" })).toEqual({
      kind: "error",
    })
    expect(signInOutcome({ mfa_required: true, mfa_challenge: { id: "c", methods: ["totp"] } })).toEqual({
      kind: "error",
    })
  })

  it("keeps only the ways of doing the step this app knows", () => {
    const res = signInOutcome({
      mfa_required: true,
      mfa_challenge: { id: "c", methods: ["totp", "sms"] },
      token: "t",
    })
    expect(res).toMatchObject({ kind: "two-step", challenge: { methods: ["totp"] } })
  })

  it("an unverified email comes first, and is not a sign-in either", () => {
    expect(signInOutcome({ verification_required: true, token: "interim" })).toEqual({ kind: "verify-email" })
  })

  it("nothing usable is an error", () => {
    expect(signInOutcome(null)).toEqual({ kind: "error" })
    expect(signInOutcome(undefined)).toEqual({ kind: "error" })
    expect(signInOutcome({})).toEqual({ kind: "error" })
    expect(signInOutcome({ token: "" })).toEqual({ kind: "error" })
    expect(signInOutcome("")).toEqual({ kind: "error" })
  })
})

describe("isCodeReady", () => {
  it("an authenticator code is exactly six digits", () => {
    expect(isCodeReady("totp", "123456")).toBe(true)
    expect(isCodeReady("totp", " 123456 ")).toBe(true)
    expect(isCodeReady("totp", "12345")).toBe(false)
    expect(isCodeReady("totp", "1234567")).toBe(false)
    expect(isCodeReady("totp", "12345a")).toBe(false)
  })

  it("a recovery code is free text, but not a stray keypress", () => {
    expect(isCodeReady("recovery_code", "a1b2-c3d4-e5f6-a7b8-c9d0-e1f2-a3b4-c5d6")).toBe(true)
    expect(isCodeReady("recovery_code", "abc")).toBe(false)
    expect(isCodeReady("recovery_code", "   ")).toBe(false)
  })
})

describe("groupSecret", () => {
  it("groups the key in fours for typing by hand", () => {
    expect(groupSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP")
    expect(groupSecret("JBSWY3DPEHPK3PXPAB")).toBe("JBSW Y3DP EHPK 3PXP AB")
    expect(groupSecret("")).toBe("")
  })
})

describe("isTwoStepRequired", () => {
  it("reads the server's refusal code, not its wording", () => {
    expect(isTwoStepRequired({ message: "anything", code: "two_step_required" })).toBe(true)
    expect(isTwoStepRequired({ message: "Unauthorized" })).toBe(false)
    expect(isTwoStepRequired(null)).toBe(false)
  })
})

describe("verifyFailure — a refused code (#3016, Medusa 2.24's exact words)", () => {
  it("the per-person lockout is shown, never 'sign in again'", () => {
    expect(verifyFailure(400, "Too many failed MFA attempts. Try again later.")).toBe("locked")
    expect(verifyFailure(429, "")).toBe("locked")
  })
  it("a spent challenge goes back to the password", () => {
    expect(verifyFailure(400, "MFA challenge has too many failed attempts")).toBe("start-again")
    expect(verifyFailure(401, "")).toBe("start-again")
  })
  it("a wrong, reused or spent code is a wrong code", () => {
    expect(verifyFailure(400, "Invalid MFA challenge code")).toBe("wrong")
    expect(verifyFailure(400, "Recovery code is invalid or already used")).toBe("wrong")
  })
  it("no answer at all is a plain failure", () => {
    expect(verifyFailure(null, "")).toBe("failed")
    expect(verifyFailure(500, "")).toBe("failed")
  })
})
