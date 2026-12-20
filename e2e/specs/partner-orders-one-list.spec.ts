import { test, expect, type Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * #2948 — the one Orders list, as a partner sees it (founder, 2026-12-20).
 *
 * Design orders, inventory orders, Ship for sellers, Incoming deliveries and
 * designs not ordered yet are all rows of ONE list, with a Type filter on top.
 * Quotes and Buying requests sit together under Orders › Quotes & requests.
 *
 * Proves each row opens its own screen (a design opens the design, an
 * incoming delivery opens its receipt), that the old addresses still land
 * somewhere sensible, and writes the screenshots for the web-jyt guide
 * "Your orders" (docs-img/guides/orders/*.png).
 *
 * @partnerui. Needs the backend on :9000 and the partner UI on :5173:
 *   pnpm --filter @jyt/backend dev
 *   (cd apps/partner-ui && pnpm dev)
 *   pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-orders-one-list.ts
 *   cd apps/backend && npx playwright test --config=../../e2e/playwright.config.ts partner-orders-one-list
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-orders-one-list-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const SHOTS = path.resolve(__dirname, "../screenshots/orders")

const hasSeed = fs.existsSync(SEED_FILE)
const seed = hasSeed ? JSON.parse(fs.readFileSync(SEED_FILE, "utf-8")) : ({} as any)

/** Thumbnails are `loading="lazy"`: wait until every image on screen is in. */
const shot = async (page: Page, name: string) => {
  await page
    .waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0), null, {
      timeout: 10_000,
    })
    .catch(() => undefined)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false })
}

const typeNav = (page: Page) => page.getByRole("navigation", { name: "Order type" })

test.describe("Partner orders: one list @partnerui", () => {
  test.skip(!hasSeed, "run e2e-seed-orders-one-list.ts first")

  test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }))

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 860 })
    await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.partnerEmail)
    await page.locator('input[name="password"]').fill(seed.partnerPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), {
      timeout: 15_000,
    })
  })

  test("🔑 every kind is a row of one list, and each row opens its own screen", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/orders`)

    // One list, with the Type filter on top. A new partner sees every Type.
    for (const label of ["All", "Design", "Inventory", "Ship for sellers", "Incoming deliveries"]) {
      await expect(typeNav(page).getByRole("link", { name: label, exact: true })).toBeVisible({
        timeout: 15_000,
      })
    }
    // The designs not ordered yet and the incoming delivery are rows here.
    await expect(page.getByText(seed.designNames[0]).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText("Incoming delivery").first()).toBeVisible()
    await expect(page.getByText("Not ordered yet").first()).toBeVisible()
    // Founder 2026-12-20: the card header first (title left, Create order
    // right, on the same row), then the Type chips under it.
    const title = await page.getByRole("heading", { name: "All orders" }).boundingBox()
    const chips = await typeNav(page).boundingBox()
    const create = await page.getByRole("button", { name: /create order/i }).boundingBox()
    expect(title && chips && create).toBeTruthy()
    expect(chips!.y).toBeGreaterThan(title!.y + title!.height)
    expect(Math.abs(create!.y + create!.height / 2 - (title!.y + title!.height / 2))).toBeLessThan(20)
    await page.waitForLoadState("networkidle")
    await shot(page, "01-orders-one-list")

    // Design: the design orders and the designs not ordered yet.
    await typeNav(page).getByRole("link", { name: "Design", exact: true }).click()
    await expect(page).toHaveURL(/\/orders\/design$/)
    await expect(page.getByText(seed.designNames[1]).first()).toBeVisible({ timeout: 15_000 })
    // Design holds design orders and designs, never the incoming delivery.
    await expect(page.getByText("On the way")).toHaveCount(0, { timeout: 15_000 })
    await page.waitForLoadState("networkidle")
    await shot(page, "02-type-design")

    // A design row opens the design itself.
    await page.getByText(seed.designNames[1]).first().click()
    await expect(page).toHaveURL(new RegExp(`/designs/${seed.designIds[1]}$`))
  })

  test("an incoming delivery opens its receipt", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/orders/incoming`)
    const row = page.getByText("Incoming delivery").first()
    await expect(row).toBeVisible({ timeout: 15_000 })
    // Incoming holds deliveries only.
    await expect(page.getByText("Not ordered yet")).toHaveCount(0, { timeout: 15_000 })
    await page.waitForLoadState("networkidle")
    await shot(page, "03-type-incoming")
    await row.click()
    await expect(page).toHaveURL(new RegExp(`/orders/incoming/${seed.inventoryOrderId}/receive$`))
  })

  test("Create order offers a Design order", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/orders`)
    await page.getByRole("button", { name: /create order/i }).click()
    await expect(page.getByRole("menuitem", { name: /design order/i })).toBeVisible()
    // Let the menu finish fading in, or the guide shows a ghost of it.
    await page.waitForTimeout(400)
    await shot(page, "04-create-order")
  })

  test("Orders › Quotes & requests holds Quotes and Buying requests", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/orders`)
    await page.getByRole("link", { name: "Quotes & requests" }).first().click()
    await expect(page).toHaveURL(/\/orders\/quotes$/)
    const sections = page.getByRole("navigation", { name: "Quotes and requests" })
    await expect(sections.getByRole("link", { name: "Quotes", exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(sections.getByRole("link", { name: "Buying requests", exact: true })).toBeVisible()
    await shot(page, "05-quotes-and-requests")

    await sections.getByRole("link", { name: "Buying requests", exact: true }).click()
    await expect(page).toHaveURL(/\/orders\/enquiries$/)
  })

  test("the old Designs list addresses land on Orders › Design", async ({ page }) => {
    await page.goto(`${PARTNER_UI}/designs`)
    await expect(page).toHaveURL(/\/orders\/design$/)
    await page.goto(`${PARTNER_UI}/orders/designs`)
    await expect(page).toHaveURL(/\/orders\/design$/)
  })
})
