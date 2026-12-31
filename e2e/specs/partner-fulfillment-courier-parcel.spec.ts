import { test, expect, type Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * Partner "Create fulfillment" with a courier we book (Neelkala order #5026,
 * 2026-12-13). Arun's Delhivery booking failed twice with Delhivery's generic
 * "An internal Error has occurred": the buyer had no phone. The parcel went
 * out at an estimated 300 g with no box size, and nothing charged the
 * freight to Neelkala.
 *
 * What this proves, in the browser:
 *   1. The shipping-method list names the carrier in one short line
 *      ("Delhivery", "Self-ship") and hides the return option; who books it
 *      and who pays sits in an info tooltip beside the dropdown.
 *   2. A courier option with a weightless product asks for the parcel weight,
 *      and will not submit without it. Self-ship does not ask.
 *   3. A buyer with no phone is refused BEFORE Delhivery, in words.
 *   4. With a phone, the booking goes through at the weight the partner typed,
 *      and the freight lands on the partner's fee row.
 *   3b. A weight typed in kg (0.035) turns red with a one-tap fix, while a
 *       swatch envelope's real 0.5 cm depth passes; sides in metres (all
 *       under 1 cm) turn red; Save refuses; the server refuses too. A small
 *       flat envelope suggests Self-ship, one tap switches to it.
 *   5. Self-ship: create the fulfillment, then "Mark as shipped" takes the
 *      courier's tracking number, which lands on the fulfillment.
 *
 * @partnerui. Needs the partner UI on :5173 and the backend on :9000 started
 * with DELHIVERY_STUB=1 (Delhivery has no sandbox; a live create is billable):
 *   pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-courier-parcel.ts
 *   DELHIVERY_STUB=1 DELHIVERY_API_TOKEN=stub pnpm --filter @jyt/backend dev
 *   (cd apps/partner-ui && pnpm dev)
 *   E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... pnpm --filter @jyt/backend e2e:test -- partner-fulfillment-courier-parcel
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-courier-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const BACKEND = process.env.E2E_BACKEND_URL || "http://localhost:9000"
const SHOTS = path.resolve(__dirname, "../screenshots/courier-parcel")

const hasSeed = fs.existsSync(SEED_FILE)
const seed = hasSeed ? JSON.parse(fs.readFileSync(SEED_FILE, "utf-8")) : ({} as any)

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false })

async function adminToken(): Promise<string> {
  const res = await fetch(`${BACKEND}/auth/user/emailpass`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: process.env.E2E_ADMIN_EMAIL || "e2e-courier-admin@jyt.test",
      password: process.env.E2E_ADMIN_PASSWORD || "supersecret",
    }),
  })
  const body: any = await res.json()
  if (!body.token) throw new Error(`admin login failed: ${JSON.stringify(body)}`)
  return body.token
}

async function admin(token: string, method: string, url: string, body?: any) {
  const res = await fetch(`${BACKEND}${url}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`)
  return json
}

test.describe("Partner fulfilment: courier, parcel weight, pre-booking check @partnerui", () => {
  test.skip(!hasSeed, "run e2e-seed-courier-parcel.ts first")
  test.describe.configure({ mode: "serial" })

  let token = ""

  test.beforeAll(async () => {
    fs.mkdirSync(SHOTS, { recursive: true })
    token = await adminToken()
    // Register the partner's warehouse with (stub) Delhivery IN the server
    // process, as onboarding does; the stub refuses an unregistered pickup.
    await admin(token, "POST", `/admin/stock-locations/${seed.locationId}/carrier-pickups`, { carrier: "delhivery" })
  })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.partnerEmail)
    await page.locator('input[name="password"]').fill(seed.partnerPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), { timeout: 15_000 })
  })

  const openForm = async (page: Page) => {
    await page.goto(`${PARTNER_UI}/orders/${seed.orderId}/fulfillment?requires_shipping=true`)
    const method = page.getByRole("combobox").filter({ hasText: /delhivery|self-ship/i }).first()
    await expect(method).toBeVisible({ timeout: 30_000 })
    return method
  }

  test("the method list names who ships and hides returns", async ({ page }) => {
    const method = await openForm(page)
    await method.click()
    const list = page.getByRole("listbox")
    await expect(list.getByRole("option", { name: /^Delhivery \(buyer's choice\)$/ })).toBeVisible()
    await expect(list.getByRole("option", { name: /^Self-ship$/ })).toBeVisible()
    await expect(list.getByRole("option", { name: /Return/ })).toHaveCount(0)
    await shot(page, "01-method-list-carrier-names")
    await page.keyboard.press("Escape")

    // One line: the trigger is no taller than the location picker above it.
    const [m, loc] = await Promise.all([
      method.boundingBox(),
      page.getByRole("combobox").first().boundingBox(),
    ])
    expect(Math.round(m!.height)).toBeLessThanOrEqual(Math.round(loc!.height) + 1)

    await page.getByTestId("shipping-method-info").hover()
    await expect(page.getByRole("tooltip")).toContainText("We book Delhivery for you")
    await expect(page.getByRole("tooltip")).toContainText("comes off your payout")
    await expect(page.getByRole("tooltip")).toContainText('Store option: "Standard Shipping"')
    await shot(page, "01b-method-tooltip")
  })

  test("a courier method asks for the weight; self-ship does not", async ({ page }) => {
    const method = await openForm(page)
    const parcel = page.getByTestId("fulfillment-parcel")
    await expect(parcel).toBeVisible()
    await expect(parcel).toContainText("weight needed")
    await expect(parcel).toContainText("has no weight of its own")
    await parcel.scrollIntoViewIfNeeded()
    await shot(page, "02-parcel-weight-needed")

    await page.getByRole("button", { name: /create fulfillment/i }).click()
    await expect(page.getByText("Enter the packed parcel's weight in grams.")).toBeVisible()
    await shot(page, "03-weight-required-error")

    await method.click()
    await page.getByRole("option", { name: /Self-ship/ }).click()
    await expect(parcel).toHaveCount(0)
    await shot(page, "04-self-ship-no-parcel-step")
    await page.getByTestId("shipping-method-info").hover()
    await expect(page.getByRole("tooltip")).toContainText("Mark as shipped")
  })

  test("a buyer with no phone is refused before Delhivery, in words", async ({ page }) => {
    await openForm(page)
    await page.getByTestId("parcel-weight").fill("420")
    await page.getByLabel("Length in cm").fill("25")
    await page.getByLabel("Width in cm").fill("20")
    await page.getByLabel("Height in cm").fill("4")
    await page.getByRole("button", { name: /create fulfillment/i }).click()
    await expect(page.getByText(/Can't book Delhivery yet: the buyer's phone number is missing/)).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(500) // let the toast finish sliding in
    await shot(page, "05-no-phone-refused-in-words")

    const { order } = await admin(token, "GET", `/admin/orders/${seed.orderId}?fields=id,*fulfillments`)
    expect(order.fulfillments ?? []).toHaveLength(0)
  })

  test("a weight typed in kg or sides in metres turn red, offer the fix, and are refused by the server", async ({ page }) => {
    // 2026-12-15: a partner sent a swatch envelope as 0.035 (meant 35 g) and
    // 31 x 15 x 0.5 cm. The 0.5 cm depth is REAL; only the weight is wrong.
    await admin(token, "POST", `/admin/orders/${seed.orderId}`, { shipping_address: { phone: "+91 98765 43210" } })
    await openForm(page)
    const parcel = page.getByTestId("fulfillment-parcel")

    // The units stay visible next to each box, not only as a placeholder.
    await expect(page.getByTestId("parcel-weight-unit")).toHaveText("g")
    for (const f of ["length_cm", "width_cm", "height_cm"]) await expect(page.getByTestId(`parcel-${f}-unit`)).toHaveText("cm")
    await expect(parcel).toContainText("Weight (grams)")
    await expect(parcel).toContainText("Length (cm)")

    await page.getByTestId("parcel-weight").fill("0.035")
    await page.getByLabel("Length in cm").fill("31")
    await page.getByLabel("Width in cm").fill("15")
    await page.getByLabel("Height in cm").fill("0.5")

    await expect(page.getByTestId("parcel-unit-error-weight_grams")).toContainText(
      "Weight is in grams. 0.035 g is too light for a parcel: for 0.035 kg enter 35."
    )
    await expect(page.getByTestId("parcel-weight")).toHaveAttribute("aria-invalid", "true")
    // The envelope's 0.5 cm depth is fine.
    await expect(page.locator('[data-testid^="parcel-unit-error-"]')).toHaveCount(1)
    await expect(page.getByLabel("Height in cm")).toHaveAttribute("aria-invalid", "false")
    const colour = await page.getByTestId("parcel-unit-error-weight_grams").locator("p,span").first()
      .evaluate((el) => getComputedStyle(el).color)
    expect(colour).not.toBe("rgb(0, 0, 0)")
    await parcel.scrollIntoViewIfNeeded()
    await shot(page, "05b-envelope-weight-in-kg-red")

    // Save refuses, and nothing is booked.
    await page.getByRole("button", { name: /create fulfillment/i }).click()
    await page.waitForTimeout(2000)
    await expect(page).toHaveURL(/\/fulfillment/)
    {
      const { order } = await admin(token, "GET", `/admin/orders/${seed.orderId}?fields=id,*fulfillments`)
      expect(order.fulfillments ?? []).toHaveLength(0)
    }

    // One tap converts it; the envelope then passes.
    await page.getByRole("button", { name: "Use 35 g" }).click()
    await expect(page.getByTestId("parcel-weight")).toHaveValue("35")
    await expect(page.getByTestId("parcel-weight")).toHaveAttribute("aria-invalid", "false")
    await expect(page.locator('[data-testid^="parcel-unit-error-"]')).toHaveCount(0)
    // 35 g, 0.5 cm deep: a small envelope. Suggest posting it themselves.
    await expect(page.getByTestId("parcel-small-self-ship-hint")).toContainText("Small envelope? Post it yourself.")
    await expect(page.getByTestId("parcel-small-self-ship-hint")).toContainText("you keep the buyer's shipping fee")
    await shot(page, "05c-envelope-converted-self-ship-hint")

    // Every side under 1 cm is metres, not a box: each side is named and fixable.
    await page.getByLabel("Length in cm").fill("0.31")
    await page.getByLabel("Width in cm").fill("0.15")
    await page.getByLabel("Height in cm").fill("0.005")
    await expect(page.getByTestId("parcel-unit-error-length_cm")).toContainText("Length is in centimetres")
    await expect(page.getByTestId("parcel-unit-error-height_cm")).toContainText("for 0.005 m enter 0.5")
    await shot(page, "05d-sides-in-metres-red")
    await page.getByTestId("parcel-unit-error-length_cm").getByRole("button", { name: "Use 31 cm" }).click()
    await expect(page.getByLabel("Length in cm")).toHaveValue("31")
    // One real side makes it a box again: the thin sides now pass.
    await expect(page.locator('[data-testid^="parcel-unit-error-"]')).toHaveCount(0)

    // One tap moves a small envelope to Self-ship: no parcel step, no courier.
    await page.getByRole("button", { name: "Switch to Self-ship" }).click()
    await expect(page.getByRole("combobox").filter({ hasText: /self-ship/i }).first()).toBeVisible()
    await expect(page.getByTestId("fulfillment-parcel")).toHaveCount(0)
    await shot(page, "05e-switched-to-self-ship")

    // An older app that skips the form check: the server refuses in words.
    const partnerToken = await page.evaluate(() => localStorage.getItem("partner_ui_auth_token"))
    const { order: o } = await admin(token, "GET", `/admin/orders/${seed.orderId}?fields=id,items.id,items.quantity`)
    const res = await fetch(`${BACKEND}/partners/orders/${seed.orderId}/fulfillments`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${partnerToken}` },
      body: JSON.stringify({
        location_id: seed.locationId,
        shipping_option_id: seed.standardOptionId,
        no_notification: true,
        items: o.items.map((i: any) => ({ id: i.id, quantity: i.quantity })),
        metadata: { parcel: { weight_grams: 0.035, length_cm: 31, width_cm: 15, height_cm: 0.5 } },
      }),
    })
    const body: any = await res.json().catch(() => ({}))
    expect(res.ok).toBe(false)
    expect(body.message).toContain('the parcel weight "0.035 g" is too small: weight is in grams (for 0.035 kg enter 35)')
    expect(body.message).toContain("Fix it in the Parcel section")
    {
      const { order } = await admin(token, "GET", `/admin/orders/${seed.orderId}?fields=id,*fulfillments`)
      expect(order.fulfillments ?? []).toHaveLength(0)
    }
  })

  test("with the phone set, it books at the partner's weight and charges the freight", async ({ page }) => {
    await admin(token, "POST", `/admin/orders/${seed.orderId}`, { shipping_address: { phone: "+91 98765 43210" } })

    await openForm(page)
    await page.getByTestId("parcel-weight").fill("420")
    await page.getByLabel("Length in cm").fill("25")
    await page.getByLabel("Width in cm").fill("20")
    await page.getByLabel("Height in cm").fill("4")
    // A real 420 g box: no "post it yourself" suggestion.
    await expect(page.getByTestId("parcel-small-self-ship-hint")).toHaveCount(0)
    await shot(page, "06-parcel-filled")
    await page.getByRole("button", { name: /create fulfillment/i }).click()
    await expect(page).toHaveURL(new RegExp(`/orders/${seed.orderId}$`), { timeout: 30_000 })
    await expect(page.getByText(/STUBWBN123|Awaiting shipping|Fulfillment #1/i).first()).toBeVisible({ timeout: 20_000 })
    await shot(page, "07-booked-order-page")

    const { order } = await admin(token, "GET", `/admin/orders/${seed.orderId}?fields=id,*fulfillments`)
    const f = order.fulfillments[0]
    expect(f.provider_id).toBe("delhivery_delhivery")
    expect(f.data.waybill).toBe("STUBWBN123")
    expect(f.data.weight_grams).toBe(420)
    expect(f.metadata.parcel).toEqual({ weight_grams: 420, length_cm: 25, width_cm: 20, height_cm: 4 })

    // The subscriber is async: wait for the freight on the partner's fee row.
    await expect
      .poll(
        async () => {
          const { fees } = await admin(token, "GET", `/admin/partners/${seed.partnerId}/fees?order_id=${seed.orderId}`)
          const fee = (fees || []).find((x: any) => x.order_id === seed.orderId)
          return fee?.metadata?.shipping_charges?.[0] ?? null
        },
        { timeout: 20_000 }
      )
      .toMatchObject({ fulfillment_id: f.id, amount: 85, carrier: "delhivery", awb: "STUBWBN123", weight_kg: 0.42 })

    // The partner sees the freight come off their payout.
    await page.reload()
    const payout = page.getByText("Your payout").locator("xpath=..")
    await expect(payout).toBeVisible({ timeout: 20_000 })
    // ₹568.94 order − ₹96.72 fee − ₹85 Delhivery freight.
    await expect(page.getByText(/₹\s*387\.22/).first()).toBeVisible()
    await payout.scrollIntoViewIfNeeded()
    await shot(page, "08-payout-after-freight")
  })
  test("self-ship: create the fulfillment, then add the tracking number", async ({ page }) => {
    test.skip(!seed.selfShipOrderId, "re-run the seed for the self-ship order")
    await page.goto(`${PARTNER_UI}/orders/${seed.selfShipOrderId}/fulfillment?requires_shipping=true`)
    const method = page.getByRole("combobox").filter({ hasText: /self-ship/i }).first()
    await expect(method).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId("fulfillment-parcel")).toHaveCount(0)
    await page.getByTestId("shipping-method-info").hover()
    await expect(page.getByRole("tooltip")).toContainText("Mark as shipped")
    await shot(page, "09-self-ship-form")
    await page.getByRole("button", { name: /create fulfillment/i }).click()

    await expect(page).toHaveURL(new RegExp(`/orders/${seed.selfShipOrderId}$`), { timeout: 30_000 })
    const markShipped = page.getByRole("button", { name: /mark as shipped/i })
    await expect(markShipped).toBeVisible({ timeout: 20_000 })
    await markShipped.scrollIntoViewIfNeeded()
    await shot(page, "10-self-ship-awaiting-shipment")
    await markShipped.click()

    // Step 1 is for our carriers; self-ship skips it.
    await expect(page.getByRole("button", { name: /continue/i })).toBeVisible({ timeout: 20_000 })
    await shot(page, "11-mark-shipped-carrier-step")
    await page.getByRole("button", { name: /continue/i }).click()

    // "Continue" must only move to the Shipment step. It used to submit the
    // form too, marking the parcel shipped with no tracking number.
    await expect(page.getByRole("tab", { name: "Shipment" })).toHaveAttribute("aria-selected", "true")
    await page.waitForTimeout(2000) // a stray submit's request would land by now
    {
      const { order } = await admin(token, "GET", `/admin/orders/${seed.selfShipOrderId}?fields=id,*fulfillments`)
      expect(order.fulfillments[0].shipped_at).toBeNull()
    }
    await page.getByRole("button", { name: /add tracking number/i }).click()
    await page.getByPlaceholder("123-456-789").first().fill("DTDC-E2E-55501")
    await page.getByPlaceholder("https://example.com/tracking/123").first().fill("https://www.dtdc.in/tracking?awb=DTDC-E2E-55501")
    await shot(page, "12-tracking-number-entered")
    await page.getByRole("button", { name: /mark as shipped/i }).last().click()

    await expect(page).toHaveURL(new RegExp(`/orders/${seed.selfShipOrderId}$`), { timeout: 30_000 })
    await expect(page.getByText("DTDC-E2E-55501").first()).toBeVisible({ timeout: 20_000 })
    await page.getByText("DTDC-E2E-55501").first().scrollIntoViewIfNeeded()
    await shot(page, "13-self-ship-shipped-with-tracking")

    const { order } = await admin(token, "GET", `/admin/orders/${seed.selfShipOrderId}?fields=id,*fulfillments,*fulfillments.labels`)
    const f = order.fulfillments[0]
    expect(f.provider_id).toMatch(/^manual/)
    expect(f.shipped_at).toBeTruthy()
    expect(f.labels.map((l: any) => l.tracking_number)).toContain("DTDC-E2E-55501")
  })
})
