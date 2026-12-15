import { test, expect, type Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * A buying-request quote shows its GST and the total to pay (#2858, founder
 * decision 2026-12-15). Before, the producer saw an ex-GST landed total and met
 * the GST only on the payment page.
 *
 * What this proves, in the browser, as the producer:
 *   1. The quote card reads Landed total → GST → Total to pay, with the GST
 *      figure the quote froze when it was made.
 *   2. The accept dialog names the total to pay, not the landed total.
 *
 * It also writes the guide's two screenshots (web-jyt
 * docs-img/guides/buying-requests/09-producer-quotes.png and
 * 10-producer-accept.png). The dialog is CANCELLED: nothing is accepted.
 *
 * @partnerui. Needs the backend on :9000 and the partner UI on :5173:
 *   pnpm --filter @jyt/backend dev
 *   (cd apps/partner-ui && pnpm dev)
 *   pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-buying-request.ts
 *   pnpm --filter @jyt/backend e2e:test -- partner-buying-request-gst
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-buying-request-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const SHOTS = path.resolve(__dirname, "../screenshots/buying-requests")

const hasSeed = fs.existsSync(SEED_FILE)
const seed = hasSeed ? JSON.parse(fs.readFileSync(SEED_FILE, "utf-8")) : ({} as any)

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false })

/** ₹ in Indian grouping, as the partner app formats it. */
const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n)

test.describe("Buying request: the quote shows GST and the total to pay @partnerui", () => {
  test.skip(!hasSeed, "run e2e-seed-buying-request.ts first")
  test.describe.configure({ mode: "serial" })

  test.beforeAll(() => {
    fs.mkdirSync(SHOTS, { recursive: true })
  })

  test.beforeEach(async ({ page }) => {
    // The size of the guide's other buying-request screenshots.
    await page.setViewportSize({ width: 1512, height: 739 })
    await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.producerEmail)
    await page.locator('input[name="password"]').fill(seed.producerPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), { timeout: 15_000 })
  })

  test("the quote card shows GST and the total to pay", async ({ page }) => {
    // The seed must have produced a quote whose GST was worked out, or this
    // spec would only photograph the "Added when you pay" fallback.
    expect(seed.tax?.status).toBe("calculated")
    expect(seed.grossTotal).not.toBeNull()

    await page.goto(`${PARTNER_UI}/orders/enquiries/${seed.enquiryId}`)
    const total = page.getByText("Total to pay", { exact: true })
    await expect(total).toBeVisible({ timeout: 30_000 })

    const gstLabel = seed.tax.inclusive ? "GST (included)" : "GST"
    const gstValue = seed.tax.inclusive ? inr(seed.tax.total) : `+ ${inr(seed.tax.total)}`
    await expect(page.getByText(gstLabel, { exact: true })).toBeVisible()
    await expect(page.getByText(gstValue, { exact: true })).toBeVisible()
    await expect(page.getByText(inr(seed.grossTotal), { exact: true })).toBeVisible()

    await total.scrollIntoViewIfNeeded()
    await shot(page, "09-producer-quotes")
  })

  test("the accept dialog names the total to pay", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/orders/enquiries/${seed.enquiryId}`)
    const accept = page.getByRole("button", { name: /accept & pay/i })
    await expect(accept).toBeVisible({ timeout: 30_000 })
    await accept.click()

    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(inr(seed.grossTotal))
    // The dialog fades in; photograph it once every animation has settled.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"))
    await shot(page, "10-producer-accept")

    // Never accept: this spec only looks.
    await dialog.getByRole("button", { name: /cancel/i }).click()
    await expect(dialog).toBeHidden()
  })
})
