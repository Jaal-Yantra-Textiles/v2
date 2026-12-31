import { nudgeText, nudgesSince, zoneFor } from "../producer-nudges"

const names = { design: "Test shirt", maker: "Test Tailor" }
const until = new Date("2027-01-15T19:00:00Z")

describe("reminders to a producer", () => {
  it("say exactly the approved words", () => {
    const say = (n: any) => {
      const t = nudgeText({ key: "k", ...n }, names, "Asia/Kolkata")
      return [t.title, t.rest].filter(Boolean).join(" ")
    }
    expect(say({ kind: "pick_fabric" })).toBe("Choose the fabric for your sample of Test shirt. The maker starts when you have chosen.")
    expect(say({ kind: "price_waiting", until })).toBe("Test Tailor has sent a price for Test shirt. It holds until 16 January 2027.")
    expect(say({ kind: "fabric_arrived", metres: "6 m", fabric: "Test linen" })).toBe("6 m of Test linen has reached Test Tailor for Test shirt.")
    expect(say({ kind: "price_ending", until })).toBe("Your price for Test shirt holds until 16 January 2027. Accept it to keep it.")
  })

  it("start on a day in India, or at a moment with its zone; anything else is off", () => {
    expect(nudgesSince("2027-01-05")?.toISOString()).toBe("2027-01-04T18:30:00.000Z")
    expect(nudgesSince(" 2027-01-05T10:00:00Z ")?.toISOString()).toBe("2027-01-05T10:00:00.000Z")
    for (const v of [undefined, "", "true", "1", "2027", "2027-01-05T10:00", "2027-13-45"]) expect(nudgesSince(v)).toBeNull()
  })

  it("use the partner's own zone, India when it is not known", () => {
    expect([zoneFor("in"), zoneFor("NZ"), zoneFor(null), zoneFor(""), zoneFor("XX")]).toEqual([
      "Asia/Kolkata", "Pacific/Auckland", "Asia/Kolkata", "Asia/Kolkata", "Asia/Kolkata",
    ])
  })
})
