import { afterEach, describe, expect, it } from "vitest"

import { publicUrl } from "../public-url"

const h = (host?: string) => new Headers(host ? { host } : {})

describe("publicUrl", () => {
  const base = process.env.NEXT_PUBLIC_BASE_URL
  afterEach(() => {
    process.env.NEXT_PUBLIC_BASE_URL = base
  })

  it("uses the buyer's host, never the server's bind address", () => {
    expect(publicUrl("/au/checkout?step=address", h("cicilabel.com")).href).toBe(
      "https://cicilabel.com/au/checkout?step=address"
    )
  })

  it("drops a port on a public host", () => {
    expect(publicUrl("/x", h("www.cicilabel.com:8001")).href).toBe(
      "https://www.cicilabel.com/x"
    )
  })

  it("falls back to the site address when the host is the bind address", () => {
    process.env.NEXT_PUBLIC_BASE_URL = "https://cicilabel.com"
    expect(publicUrl("/au/checkout", h("0.0.0.0:8001")).href).toBe(
      "https://cicilabel.com/au/checkout"
    )
    expect(publicUrl("/au/checkout", h()).href).toBe(
      "https://cicilabel.com/au/checkout"
    )
  })

  it("keeps http and the port on localhost", () => {
    expect(publicUrl("/in", h("localhost:8000")).href).toBe("http://localhost:8000/in")
  })
})
