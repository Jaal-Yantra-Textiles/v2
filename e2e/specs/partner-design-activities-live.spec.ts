import { APIRequestContext, expect, Page, test } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * The activities on a producer's design page, against the real server: the
 * steps, the metres and the days come from GET /partners/designs/:id/plan.
 *
 * One design, 60 shirts, two fabrics to choose from, both already set aside for
 * this producer at the maker:
 *   Blue slub   122 m, 2 m a shirt     → enough for all of it
 *   Red stripe  13.75 m, 1.75 m a shirt → 6 now, 54 wait for weaving (20 to 30 days)
 *
 * @partnerui — needs the partner UI on :5173 and the seed (`pnpm e2e:seed`).
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const BACKEND = process.env.E2E_BACKEND_URL || "http://localhost:9000"
// CI uploads this folder. `test-results` is emptied by the next Playwright step, and a file under apps/backend restarts the dev server.
const SHOTS = path.resolve(__dirname, "../../playwright-report/design-activities")

type Login = { id: string; email: string; password: string }
let producer: Login
let designId: string
let blue: string
let red: string

const signedIn = async (request: APIRequestContext, actor: "user" | "partner", who: { email: string; password: string }) => {
  const call = async (method: "GET" | "POST", url: string, data?: unknown, headers = {}) => {
    const res = await request.fetch(`${BACKEND}${url}`, { method, data, headers })
    if (!res.ok()) throw new Error(`${method} ${url}: ${res.status()} ${await res.text()}`)
    return res.json()
  }
  const { token } = await call("POST", `/auth/${actor}/emailpass`, { email: who.email, password: who.password })
  const headers = { Authorization: `Bearer ${token}` }
  return {
    post: (url: string, data: unknown = {}) => call("POST", url, data, headers),
    get: (url: string) => call("GET", url, undefined, headers),
  }
}

/** Where every tile and row is, against the board, so scrolling does not count. */
const places = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector("[data-testid=design-board]")!.getBoundingClientRect()
    return [...document.querySelectorAll(".jyt-tile, .jyt-step, .jyt-partner")].map((e) => {
      const b = e.getBoundingClientRect()
      return [b.x - top.x, b.y - top.y, b.width, b.height].map((n) => Math.round(n)).join(",")
    })
  })
const bright = async (page: Page) => {
  await page.waitForTimeout(400)
  return page.locator(".jyt-tile").evaluateAll((els) =>
    els.filter((e) => Number(getComputedStyle(e).opacity) > 0.9).map((e) => (e as HTMLElement).innerText.split("\n")[0])
  )
}
/** The whole board in one picture: the portal scrolls inside itself, so the window is made tall for it. */
const shoot = async (page: Page, name: string, width: number, height: number) => {
  await page.setViewportSize({ width, height: width < 700 ? 4200 : 2100 })
  // From the top, nothing pointed at, nothing focused.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.evaluate(() => document.querySelectorAll("*").forEach((el) => (el.scrollTop = 0)))
  await page.mouse.move(300, 300)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` })
  await page.setViewportSize({ width, height })
}
const row = (page: Page, name: string, phase = "full") =>
  page.getByTestId(`phase-${phase}`).locator(".jyt-step").filter({ hasText: name })

const open = async (page: Page) => {
  await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
  await page.locator('input[name="email"]').fill(producer.email)
  await page.locator('input[name="password"]').fill(producer.password)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), undefined, { timeout: 30_000 })
  await page.goto(`${PARTNER_UI}/designs/${designId}`)
  await expect(page.getByTestId("design-activities")).toBeVisible({ timeout: 60_000 })
}
const choose = async (page: Page, id: string) => {
  await row(page, "Choose the fabric", "sample").getByRole("button").last().click()
  const drawer = page.getByRole("dialog")
  await drawer.getByTestId(`fabric-${id}`).click()
  await expect(drawer.getByTestId(`fabric-${id}`)).toContainText("Chosen")
  return drawer
}

test.describe("Design activities, real server @partnerui", () => {
  test.setTimeout(180_000)

  test.beforeAll(async ({ request }) => {
    if (!fs.existsSync(SEED_FILE)) throw new Error(`No seed at ${SEED_FILE}: run "pnpm e2e:seed" first`)
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))
    if (!seed.designActivities) throw new Error("The seed has no designActivities: run it again")
    const maker: Login = seed.designActivities.maker
    producer = seed.designActivities.producer
    const admin = await signedIn(request, "user", seed)
    const studio = await signedIn(request, "partner", producer)

    // JYT's own shelf, on record as it is on a real server: without one the server cannot tell JYT's stock from a maker's.
    const shelf = (await admin.post("/admin/stock-locations", { name: `E2E JYT shelf ${Date.now()}` })).stock_location.id
    await admin.post("/admin/location-ownership", { stock_location_id: shelf, is_core: true })

    const fabric = async (title: string, metres: number) => {
      const id = (await admin.post("/admin/inventory-items", { title, sku: `e2e-${title.replace(" ", "-")}-${Date.now()}` })).inventory_item.id
      await admin.post(`/admin/inventory-items/${id}/rawmaterials`, {
        rawMaterialData: { name: title, composition: "test fibre", unit_of_measure: "Meter", unit_cost: 10, cost_currency: "inr" },
      })
      await admin.post(`/admin/inventory-items/${id}/location-levels`, {
        location_id: seed.designActivities.makerStoreId, stocked_quantity: metres,
      })
      await admin.post("/admin/material-earmarks", {
        inventory_item_id: id, holder_partner_id: maker.id, held_for_partner_id: producer.id, quantity: metres,
      })
      return id as string
    }
    blue = await fabric("Blue slub", 122)
    red = await fabric("Red stripe", 13.75)
    const { inventory_item } = await admin.get(`/admin/inventory-items/${red}?fields=id,raw_materials.id`)
    const rawId = [inventory_item.raw_materials].flat()[0].id
    await admin.post(`/admin/inventory-items/${red}/rawmaterials/${rawId}/weaving`, { days: { min: 20, max: 30 } })

    designId = (
      await studio.post("/partners/designs", {
        name: "Collar shirt", description: "A plain shirt", design_type: "Original", priority: "High",
        size_sets: [{ size_label: "M", measurements: { chest: 96 } }],
      })
    ).design.id
    await studio.post(`/partners/designs/${designId}/inventory`, {
      inventoryItems: [{ inventoryId: blue, plannedQuantity: 2 }, { inventoryId: red, plannedQuantity: 1.75 }],
    })
    const { estimate_request } = await studio.post(`/partners/designs/${designId}/estimate-requests`, {
      maker_ids: [maker.id], purpose: "sample", full_quantity: 60, facets: { technique: "stitching", quantity: 1 },
    })
    const tailor = await signedIn(request, "partner", maker)
    await tailor.post(`/partners/inquiries/${estimate_request.id}/submit`, {
      verdict: "can_make", unit_price: 100, lead_time_days: 6, full_order: { unit_price: 90, lead_time_days: 30 },
    })
  })

  test("enough fabric at the maker: no weaving, 120 m, 30 days", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 })
    await open(page)
    const drawer = await choose(page, blue)
    await expect(drawer.getByTestId(`fabric-${blue}`)).toContainText("122 m at the maker, enough for 61 pieces")
    await page.keyboard.press("Escape")
    const full = page.getByTestId("phase-full")
    await expect(full).toContainText("Needs 120 m, 120 m at Neemstitch Tailors")
    await expect(full).toContainText("The fabric for all of it is at the maker.")
    await expect(page.getByTestId("total-full")).toContainText("30 days")
    await expect(page.getByTestId("design-activities")).not.toContainText(/weav|Order the fabric|Send the fabric/i)
    await shoot(page, "held", 1280, 1000)
  })

  test("not enough: 6 now, 54 wait for weaving; the mouse lights up tiles and moves nothing", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 })
    await open(page)
    await choose(page, red)
    await page.keyboard.press("Escape")
    const full = page.getByTestId("phase-full")
    await expect(full).toContainText("Needs 105 m, 12 m at Neemstitch Tailors, 93 m to weave")
    await expect(full).toContainText("6 can be made now. 54 wait for weaving, 20 to 30 days.")
    await expect(row(page, "Weave the fabric")).toContainText("20 to 30 days")
    await expect(row(page, "Make 60 pieces")).toContainText("30 days")
    await expect(page.getByTestId("total-full")).toContainText("50 to 60 days")
    for (const name of ["Order the fabric", "Send the fabric", "Count the fabric in"]) await expect(row(page, name)).toBeVisible()

    // Escape gave the focus back to its row, which shows its tiles; a mouse that comes and goes restores all.
    await row(page, "Make 60 pieces").hover()
    await page.mouse.move(2, 2)
    const all = await bright(page)
    const before = await places(page)
    expect(all.length).toBeGreaterThan(3)
    await row(page, "Weave the fabric").hover()
    const lit = await bright(page)
    expect(lit.join()).toContain("Red stripe")
    expect(lit.join()).not.toContain("Blue slub")
    expect(lit.length).toBeLessThan(all.length)
    expect(await places(page)).toEqual(before)
    await page.mouse.move(2, 2)
    expect(await bright(page)).toEqual(all)
    await shoot(page, "weave", 1280, 1000)

    await row(page, "Weave the fabric").getByRole("button").first().click()
    const drawer = page.getByRole("dialog")
    await expect(drawer).toContainText("20 to 30 days. Set by JYT")
    await expect(drawer).toContainText("93 m to weave")
    await page.keyboard.press("Escape")
    // The choice is kept, and so is what follows from it.
    await page.reload()
    await expect(page.getByTestId("phase-full")).toContainText("54 wait for weaving", { timeout: 60_000 })
  })

  test.describe("a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    test("a tap lights up tiles, another clears; nothing moves or runs off the side", async ({ page }) => {
      await open(page)
      await choose(page, red)
      await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click()
      await expect(page.getByTestId("phase-full")).toContainText("93 m to weave")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      const all = await bright(page)
      const before = await places(page)
      const weave = row(page, "Weave the fabric").getByRole("button").first()
      await weave.tap()
      await expect(page.getByRole("dialog")).toHaveCount(0)
      expect((await bright(page)).length).toBeLessThan(all.length)
      expect(await places(page)).toEqual(before)
      await weave.tap()
      expect(await bright(page)).toEqual(all)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await shoot(page, "weave", 390, 844)

      await choose(page, blue)
      await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click()
      await expect(page.getByTestId("phase-full")).toContainText("120 m at Neemstitch Tailors")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await shoot(page, "held", 390, 844)
    })
  })
})
