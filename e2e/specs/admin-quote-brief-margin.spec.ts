import { expect, Page, test } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

import { signedIn } from "../helpers/signed-in"

/**
 * Staff see what a quote brief costs us and what we keep (#3219), in the admin.
 *
 * A brief for 24 stoles, woven at a price we sell at. Staff open the brief,
 * say what the workshop charges us for the weaving, and the page then shows
 * the cost under the rate and the margin under the style's name: the same
 * figures the server gives for that brief.
 *
 * Invented names and figures. Nothing is sent to a buyer: the brief is never
 * opened to one.
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const SELL = 1750
const COST = 1100
const PIECES = 24

/** The page's own way of writing money. */
const grouped = (v: number) => Number(v).toLocaleString("en-IN")
const money = (low: number, high: number) => `INR ${grouped(low)}${high !== low ? `–${grouped(high)}` : ""}`

const signInToAdmin = async (page: Page, seed: { email: string; password: string }) => {
  await page.goto("/app/login")
  await page.locator('input[name="email"]').waitFor({ timeout: 60_000 })
  await page.locator('input[name="email"]').fill(seed.email)
  await page.locator('input[name="password"]').fill(seed.password)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL(/\/app\/(?!login)/, { timeout: 15_000 })
}

test.describe("What a quote brief costs us, for staff (#3219)", () => {
  test.setTimeout(180_000)

  test("staff say what the workshop charges, and the brief shows the cost and what we keep", async ({ page, request }) => {
    if (!fs.existsSync(SEED_FILE)) throw new Error(`No seed at ${SEED_FILE}: run "pnpm e2e:seed" first`)
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))
    const admin = await signedIn(request, "user", seed)
    const partner = seed.quotePartnerId as string

    // Two prices for the same weaving: what we sell at, and what the workshop charges us.
    const u = Date.now()
    const rate = (price_low: number, kind: "sell" | "maker_cost") =>
      admin.post(`/admin/partners/${partner}/capability-rates`, {
        technique: "handloom_weaving", unit: "piece", price_low, currency_code: "inr", tax_basis: "gst_exclusive",
        source: "admin_estimate", status: "confirmed", kind, notes: `e2e ${u}`,
      })
    await rate(SELL, "sell")
    await rate(COST, "maker_cost")
    const listed = ((await admin.get(`/admin/partners/${partner}/capability-rates`)).rates as any[]).filter((r) => r.notes === `e2e ${u}`)
    const sell = listed.find((r) => r.kind === "sell")
    const cost = listed.find((r) => r.kind === "maker_cost")
    expect(sell && cost, "both rates were saved with what they mean").toBeTruthy()

    const title = `Test stoles ${u}`
    const { brief: made } = await admin.post("/admin/quote-briefs", {
      partner_id: partner, title, buyer_email: `buyer-${u}@example.com`, recipient_name: "Test Buyer",
      destination_country_code: "in", currency_code: "inr",
      options: [{ title: "Plain", steps: [{ label: "Weaving", technique: "handloom_weaving", choices: [{ partner_id: partner, rate_id: sell.id }] }] }],
    })
    const at = `/admin/quote-briefs/${made.id}`
    const option = made.options[0]
    const { part_id } = await admin.post(`${at}/options/${option.id}/parts`, { title: `Plain stole ${u}`, quantity: PIECES, size: "70 x 200 cm" })
    await admin.post(`${at}/steps/${option.steps[0].id}`, { part_id })
    const before = (await admin.get(at)).brief.options[0]
    expect(before.steps[0].choices[0].cost ?? null).toBeNull()

    await page.setViewportSize({ width: 1440, height: 1000 })
    await signInToAdmin(page, seed)

    // The brief opens with a skeleton while it is read, never an error.
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    await page.route(new RegExp(`/admin/quote-briefs/${made.id}(\\?|$)`), async (route) => {
      if (route.request().method() === "GET") await gate
      await route.continue().catch(() => undefined)
    })
    await page.goto(`/app/quotes/briefs/${made.id}`)
    await expect(page.locator(".animate-pulse").first()).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0)
    await expect(page.getByText(/something went wrong|unexpected error|an error occurred/i)).toHaveCount(0)
    release()
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 60_000 })

    // Before staff say what it costs us, no cost and no margin is made up.
    const row = page.getByRole("row").filter({ hasText: "Weaving" })
    await expect(row).toContainText(money(SELL, SELL))
    await expect(page.getByText(/Costs us/)).toHaveCount(0)

    // "What they charge us" offers the workshop's price, never the one we sell at.
    await row.getByRole("button").last().click()
    await page.getByRole("menuitem", { name: "Change rate" }).click()
    const drawer = page.getByRole("dialog")
    await expect(drawer).toContainText("What they charge us (only staff see this)")
    await drawer.getByRole("combobox", { name: "What they charge us" }).click()
    await expect(page.getByRole("option", { name: new RegExp(`INR ${COST} / piece · they charge us`) })).toBeVisible()
    await expect(page.getByRole("option", { name: new RegExp(`INR ${SELL} / piece`) })).toHaveCount(0)
    await page.getByRole("option", { name: new RegExp(`INR ${COST} / piece · they charge us`) }).click()
    const saved = page.waitForResponse((r) => r.url().includes(`${at}/choices/`) && r.request().method() === "POST")
    await drawer.getByRole("button", { name: "Save", exact: true }).click()
    expect((await saved).status()).toBeLessThan(300)
    await expect(drawer).toHaveCount(0, { timeout: 30_000 })

    // The server's figures for this brief, and the same on the page.
    const after = (await admin.get(at)).brief.options[0]
    const choice = after.steps[0].choices[0]
    expect(choice).toMatchObject({ cost_rate_id: cost.id, cost: { low: COST, high: COST } })
    const m = after.margin
    expect(m).toMatchObject({ cost_low: COST * PIECES, margin_low: (SELL - COST) * PIECES, missing: [] })
    await expect(row).toContainText(`Costs us ${money(choice.cost.low, choice.cost.high)}`, { timeout: 30_000 })
    await expect(page.getByText(/^Costs us .* we keep /)).toHaveText(
      `Costs us ${money(m.cost_low, m.cost_high)}, we keep ${money(m.margin_low, m.margin_high)} (${m.percent_low}${
        m.percent_high !== m.percent_low ? `–${m.percent_high}` : ""
      }%)`
    )
  })
})
