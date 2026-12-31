import fs from "fs"
import path from "path"

import { askGap, isBuyersFigure, quotedFigures } from "../figures"
import { betterPriceText } from "../notice"

const src = path.join(__dirname, "../../..")

describe("the buyer's own price stays with JYT", () => {
  /** Only these may touch the table. A new reader has to be added here on purpose. */
  const ALLOWED = [
    /^lib\/price-asks\//,
    /^admin\//,
    /^api\/admin\/price-asks\//,
    /^api\/admin\/mcp\/lib\/(registry|tool-slice)\.ts$/,
    /^lib\/instance-profile\.ts$/,
    /^api\/store\/b2b\/quotes\/\[token\]\/price-ask\//,
    /^api\/store\/b2b\/buying-requests\//,
    /^api\/middlewares\.ts$/,
    /^lib\/buying-requests\/(create|deposit|buyer-view)\.ts$/,
    // Only names the two emails; it never reads the table.
    /^lib\/store-email-templates\/index\.ts$/,
    /^modules\/partner-quote\/(service\.ts|models\/partner-quote-price-ask\.ts|migrations\/)/,
  ]
  it("is read nowhere else", () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === "node_modules" ? [] : walk(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []
      )
    const files = walk(src)
    expect(files.length).toBeGreaterThan(1000)
    const readers = files
      .filter((f) => /price[-_]asks?\b|PriceAsk/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(src, f))
    expect(readers).toContain("lib/price-asks/buyer.ts")
    expect(readers.filter((f) => !ALLOWED.some((a) => a.test(f)))).toEqual([])
  })
  it("has no relation that could bring it along with a quote or a request", () => {
    const model = fs.readFileSync(path.join(src, "modules/partner-quote/models/partner-quote-price-ask.ts"), "utf8")
    expect(model).not.toMatch(/belongsTo|hasMany|hasOne|manyToMany/)
  })
  it("the words to the shop never say that a buyer asked", () => {
    const quote = { recipient_company: "Verma Interiors", currency_code: "inr" }
    expect(betterPriceText(quote, null).body).toBe(
      "Can you offer a lower price on your quote for Verma Interiors? If you can, send a new quote. If not, you do not need to do anything."
    )
    expect(betterPriceText(quote, { amount: 900, basis: "piece" }).body).toContain("JYT suggests")
  })
})

describe("the sums", () => {
  const lines = [{ quantity: 25 }, { quantity: 4 }]
  const quote = { currency_code: "inr", quoted_subtotal: 29_000, quoted_landed_total: 30_000, quoted_tax_total: 1500, quoted_tax_inclusive: false }

  it("reads a quote both ways", () => {
    expect(quotedFigures(quote, lines)).toEqual({ currency_code: "inr", pieces: 29, per_piece: 1000, total: 31_500 })
    expect(quotedFigures({ ...quote, quoted_tax_inclusive: true }, lines).total).toBe(30_000)
    expect(quotedFigures({ currency_code: "inr" }, [])).toEqual({ currency_code: "inr", pieces: 0, per_piece: null, total: null })
  })
  it("says how far apart they are, and nothing across currencies", () => {
    const q = quotedFigures(quote, lines)
    expect(askGap({ amount: 900, basis: "piece", currency_code: "INR" }, q)).toEqual({ quoted: 1000, asked: 900, difference: 100, percent: 10 })
    expect(askGap({ amount: 33_075, basis: "total", currency_code: "inr" }, q)).toMatchObject({ difference: -1575, percent: -5 })
    expect(askGap({ amount: 900, basis: "piece", currency_code: "usd" }, q)).toBeNull()
    expect(askGap({ amount: 900, basis: "piece", currency_code: "inr" }, null)).toBeNull()
  })
  it.each([
    [{ amount: 900, basis: "piece" }, { amount: 900, basis: "piece" }, true],
    [{ amount: 26_100, basis: "total" }, { amount: 900, basis: "piece" }, true],
    [{ amount: 900, basis: "piece" }, { amount: 26_100, basis: "total" }, true],
    // 26,000 / 29 = 896.5517…, said to the cent.
    [{ amount: 896.55, basis: "piece" }, { amount: 26_000, basis: "total" }, true],
    [{ amount: 901, basis: "piece" }, { amount: 900, basis: "piece" }, false],
    [{ amount: 900, basis: "total" }, { amount: 900, basis: "piece" }, false],
  ] as const)("typed %j, asked %j: the buyer's own = %s", (typed, ask, same) => {
    expect(isBuyersFigure(typed, ask, 29)).toBe(same)
  })
})
