import { test, expect, type Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * What JYT pays a partner for an order, in the partner's order summary.
 *
 *  - A sale on their own store: every deduction and the total, exactly as the
 *    payout works them out (`GET /partners/orders/:id/partner-fee` → `payout`).
 *  - Any other order that carries a fee: the charges, no total, and one line
 *    saying why there is none.
 *
 * @partnerui — needs the partner-UI dev server on :5173, which the e2e config
 * does not boot, so this is excluded on CI via `grepInvert`. Run locally with:
 *   (cd apps/partner-ui && pnpm dev) &
 *   pnpm --filter @jyt/backend e2e:test -- partner-order-payout-summary
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"

type Seed = {
  gateOrderId: string
  gatePartnerEmail: string
  gatePartnerPassword: string
  gateFee: { commission: number; shipping: number; net: number }
  storeSale: {
    orderId: string
    email: string
    password: string
    goods: number
    fee: number
    shipping: number
    net: number
  }
}

const seed: Seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))

/** The amount in a rendered row, whatever the currency symbol or grouping. */
const amount = (text: string) => Number((text.match(/[\d,]+(?:\.\d+)?/g) || []).pop()?.replace(/,/g, ""))

const logIn = async (page: Page, email: string, password: string) => {
  await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), { timeout: 15_000 })
}

const partnerFee = async (page: Page, orderId: string) => {
  const token = await page.evaluate(() => localStorage.getItem("partner_ui_auth_token"))
  const res = await page.request.get(`http://localhost:9000/partners/orders/${orderId}/partner-fee`, {
    headers: { authorization: `Bearer ${token}` },
  })
  expect(res.status()).toBe(200)
  return res.json()
}

test.describe("Partner order payout summary @partnerui", () => {
  test("a sale on their own store: each deduction and the total, as the payout has them", async ({ page }) => {
    const sale = seed.storeSale
    await logIn(page, sale.email, sale.password)
    const { payout, display, no_payout } = await partnerFee(page, sale.orderId)
    // The seeded arithmetic: 1500 − 255 − 70 = 1175.
    expect(payout).toMatchObject({
      state: "awaiting_delivery",
      goods: sale.goods,
      fee: sale.fee,
      shipping: sale.shipping,
      amount: sale.net,
    })
    expect(display.net_payout).toBe(sale.net)
    expect(no_payout).toBeNull()

    await page.goto(`${PARTNER_UI}/orders/${sale.orderId}`)
    const block = page.getByTestId("order-payout")
    await expect(block).toBeVisible({ timeout: 30_000 })
    // Label and amount of every row, in order, equal to what the server computed.
    const rows = await block
      .locator("> div")
      .evaluateAll((els) => els.map((el) => [el.children[0].textContent, el.children[1].textContent]))
    expect(rows.map(([label, value]) => [label, amount(value!)])).toEqual([
      ["Items, before tax", payout.goods],
      ["JYT store fee", payout.fee],
      ["Courier cost above what the buyer paid", payout.shipping],
      ["You receive", payout.amount],
    ])
    await expect(block).toContainText("It can be paid out 7 days after delivery.")
    await expect(page.getByTestId("order-charges")).toHaveCount(0)
  })

  test("an order JYT does not pay out as a store sale: the charges, no total, and why", async ({ page }) => {
    await logIn(page, seed.gatePartnerEmail, seed.gatePartnerPassword)
    const { payout, display, no_payout } = await partnerFee(page, seed.gateOrderId)
    expect(payout).toBeNull()
    expect(no_payout).toBe("not_store_sale")
    expect(display).toMatchObject({
      fee_amount: seed.gateFee.commission,
      shipping: { amount: seed.gateFee.shipping, carrier: "shiprocket", is_foreign_currency: false },
      net_payout: null,
    })

    await page.goto(`${PARTNER_UI}/orders/${seed.gateOrderId}`)
    const block = page.getByTestId("order-charges")
    await expect(block).toBeVisible({ timeout: 30_000 })
    await expect(block).toContainText("Charges on this order")
    await expect(block).toContainText(/platform commission/i)
    await expect(block).toContainText(/platform shipping/i)
    await expect(block).toContainText("JYT does not pay this order out as a sale on your own store")
    await expect(page.getByText(/your payout|you receive/i)).toHaveCount(0)

    // The old sidebar card would show the same deduction twice on one page.
    await expect(page.getByRole("heading", { name: /platform commission/i })).toHaveCount(0)
  })
})
