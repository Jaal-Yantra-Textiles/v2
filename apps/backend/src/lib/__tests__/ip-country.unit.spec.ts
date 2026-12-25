import { countryFromIp, firstForwardedIp } from "../ip-country"

describe("countryFromIp", () => {
  const before = process.env.ANALYTICS_GEOIP
  afterEach(() => {
    if (before === undefined) delete process.env.ANALYTICS_GEOIP
    else process.env.ANALYTICS_GEOIP = before
  })

  it("finds the country of a public IPv4 address", () => {
    expect(countryFromIp("8.8.8.8")).toBe("US")
    expect(countryFromIp("49.36.0.1")).toBe("IN")
    expect(countryFromIp("81.2.69.142")).toBe("GB")
  })

  it("finds the country of an IPv6 address", () => {
    expect(countryFromIp("2001:4860:4860::8888")).toBe("US")
  })

  it("uses the first address of a forwarded list", () => {
    expect(countryFromIp("49.36.0.1, 8.8.8.8")).toBe("IN")
  })

  it("answers null for a private, local, empty or malformed address", () => {
    for (const ip of ["10.0.0.4", "192.168.1.9", "172.20.0.3", "127.0.0.1", "::1", "", "not-an-ip", null, undefined]) {
      expect(countryFromIp(ip as any)).toBeNull()
    }
  })

  it("answers null when the lookup is switched off", () => {
    process.env.ANALYTICS_GEOIP = "off"
    expect(countryFromIp("8.8.8.8")).toBeNull()
  })
})

describe("firstForwardedIp", () => {
  it("strips a port, brackets and the IPv4-in-IPv6 prefix", () => {
    expect(firstForwardedIp("49.36.0.1:51234")).toBe("49.36.0.1")
    expect(firstForwardedIp("[2001:db8::1]:443")).toBe("2001:db8::1")
    expect(firstForwardedIp("::ffff:49.36.0.1")).toBe("49.36.0.1")
  })
})
