import { describeLastSeen, describePushDevices } from "../partner-last-seen"

const NOW = new Date("2026-12-23T12:00:00.000Z")
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60000).toISOString()

describe("describeLastSeen", () => {
  it("never says 'never': nothing recorded means not seen since tracking began", () => {
    expect(describeLastSeen(null, null, NOW)).toBe("Not seen since tracking began")
    expect(describeLastSeen(undefined, "android", NOW)).toBe("Not seen since tracking began")
    expect(describeLastSeen(null, null, NOW, "2026-12-23")).toBe("Not seen since tracking began (2026-12-23)")
  })

  it("says how long ago and from which app", () => {
    expect(describeLastSeen(ago(0), "web", NOW)).toBe("just now (Website)")
    expect(describeLastSeen(ago(1), "android", NOW)).toBe("1 minute ago (Android)")
    expect(describeLastSeen(ago(45), "ios", NOW)).toBe("45 minutes ago (iPhone)")
    expect(describeLastSeen(ago(180), "android", NOW)).toBe("3 hours ago (Android)")
    expect(describeLastSeen(ago(60 * 24), null, NOW)).toBe("1 day ago")
    expect(describeLastSeen(ago(60 * 24 * 12), undefined, NOW)).toBe("12 days ago")
  })

  it("leaves the app out when it is not known", () => {
    expect(describeLastSeen(ago(5), "fridge", NOW)).toBe("5 minutes ago")
  })
})

describe("describePushDevices", () => {
  it("0 is an answer, missing is not", () => {
    expect(describePushDevices(0)).toBe("No phone registered: a push reaches nobody")
    expect(describePushDevices(undefined)).toBe("—")
    expect(describePushDevices(null)).toBe("—")
  })

  it("counts phones", () => {
    expect(describePushDevices(1)).toBe("1 phone registered")
    expect(describePushDevices(3)).toBe("3 phones registered")
  })
})
