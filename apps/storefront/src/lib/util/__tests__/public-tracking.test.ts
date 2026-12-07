import { describe, expect, it } from "vitest"

import {
  formatEta,
  formatEventTime,
  isOffPathStatus,
  isTrackHost,
  normalizeAwbInput,
  stepIndexFor,
  trackRouteFor,
} from "../public-tracking"

describe("trackRouteFor", () => {
  it("serves /track and /track/* as-is on any host (no region redirect)", () => {
    expect(trackRouteFor("cicilabel.com", "/track")).toEqual({ action: "next" })
    expect(trackRouteFor("cicilabel.com", "/track/D1234567")).toEqual({ action: "next" })
    expect(trackRouteFor("track.cicilabel.com", "/track/D1234567")).toEqual({ action: "next" })
  })

  it("leaves normal store paths alone on the main host", () => {
    expect(trackRouteFor("cicilabel.com", "/")).toBeNull()
    expect(trackRouteFor("cicilabel.com", "/in/products/x")).toBeNull()
    expect(trackRouteFor("cicilabel.com", "/tracking")).toBeNull()
    expect(trackRouteFor("cicilabel.com", "/D1234567")).toBeNull()
  })

  it("on track. host: / rewrites to the form, a bare AWB redirects, the rest goes to /track", () => {
    expect(trackRouteFor("track.cicilabel.com", "/")).toEqual({ action: "rewrite", pathname: "/track" })
    expect(trackRouteFor("track.cicilabel.com", "/D1234567")).toEqual({ action: "redirect", pathname: "/track/D1234567" })
    expect(trackRouteFor("track.cicilabel.com", "/in/products/x")).toEqual({ action: "redirect", pathname: "/track" })
    expect(trackRouteFor("TRACK.cicilabel.com:443", "/cart")).toEqual({ action: "redirect", pathname: "/track" })
  })

  it("lets files through on the track. host", () => {
    expect(trackRouteFor("track.cicilabel.com", "/logo.png")).toBeNull()
  })
})

describe("isTrackHost", () => {
  it("matches only a track. subdomain", () => {
    expect(isTrackHost("track.cicilabel.com")).toBe(true)
    expect(isTrackHost("cicilabel.com")).toBe(false)
    expect(isTrackHost("shop.cicilabel.com")).toBe(false)
    expect(isTrackHost("racktrack.com")).toBe(false)
    expect(isTrackHost(null)).toBe(false)
  })
})

describe("normalizeAwbInput", () => {
  it("strips spaces a customer pastes and enforces 6-30 alphanumerics", () => {
    expect(normalizeAwbInput(" D123 4567 ")).toBe("D1234567")
    expect(normalizeAwbInput("12345")).toBeNull()
    expect(normalizeAwbInput("D12-34567")).toBeNull()
    expect(normalizeAwbInput("A".repeat(31))).toBeNull()
  })
})

describe("stepper", () => {
  it("indexes happy-path statuses and flags off-path ones", () => {
    expect(stepIndexFor("booked")).toBe(0)
    expect(stepIndexFor("out_for_delivery")).toBe(3)
    expect(stepIndexFor("delivered")).toBe(4)
    expect(stepIndexFor("rto")).toBe(-1)
    expect(isOffPathStatus("rto")).toBe(true)
    expect(isOffPathStatus("cancelled")).toBe(true)
    expect(isOffPathStatus("in_transit")).toBe(false)
  })
})

describe("formatting", () => {
  it("formats event time in IST, falling back to the carrier's text", () => {
    expect(formatEventTime({ time: "2026-11-28T05:00:00.000Z", time_text: null })).toMatch(/28 Nov.*10:30/)
    expect(formatEventTime({ time: null, time_text: "Thursday" })).toBe("Thursday")
  })
  it("formats an ETA date or passes through text", () => {
    expect(formatEta("2026-12-01T18:30:00.000Z")).toMatch(/2 Dec/)
    expect(formatEta("2-3 days")).toBe("2-3 days")
    expect(formatEta(null)).toBeNull()
  })
})
