import { expect, Page, Route, test } from "@playwright/test"

import { heldPlan, wovenPlan } from "../../apps/partner-ui/src/lib/__fixtures__/design-plan"

/**
 * The producer's design page: the activities on the left, the moodboard on the
 * right, and one lights up the other without anything moving.
 *
 * Every answer here is made up, so it checks the page alone: each state, each
 * width, the mouse, a finger and the keyboard. The same page against the real
 * server is `partner-design-activities-live.spec.ts`.
 *
 * @partnerui — needs the partner UI on :5173.
 */

const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const PHOTOS = "https://automatic.jaalyantra.com"
const SHOTS = process.env.ACTIVITY_SHOTS

const material = (n: number, name: string) => ({
  id: `line_${n}`,
  inventory_item_id: `iitem_${n}`,
  planned_quantity: [2, 1.75, null][n - 1],
  inventory_item: {
    id: `iitem_${n}`,
    title: name,
    raw_materials: { id: `raw_${n}`, name, unit_of_measure: "Meter", media: { files: [`${PHOTOS}/swatch-${n}.jpg`] } },
  },
})
const materials = [material(1, "Blue slub"), material(2, "Red stripe"), material(3, "White plain")]
const design = {
  id: "design_act",
  name: "Collar shirt",
  is_owner: true,
  status: "Conceptual",
  product_type: "shirt",
  description: "A plain shirt.",
  media_files: [1, 2, 3].map((n) => ({ id: `photo_${n}`, url: `${PHOTOS}/photo-${n}.jpg` })),
  size_sets: [{ size_label: "M", measurements: { chest: 96 } }, { size_label: "L", measurements: { chest: 102 } }],
  inventory_items: materials.map((m) => m.inventory_item),
}
const request = {
  id: "req_1",
  status: "open",
  facets: { technique: "stitching", quantity: 1, materials: [{ name: "Red stripe", source: "jyt" }] },
  purpose: "sample",
  full_quantity: 60,
  note: null,
  reference_media_ids: [],
  created_at: "2026-12-01T00:00:00.000Z",
  after_request_id: null,
  estimates: [
    {
      response_id: "resp_1", maker: { id: "maker_1", name: "Neemstitch" }, state: "firm", verdict: "can_make", quantity: 1,
      unit: "piece", unit_price: 700, setup_fee: null, total: 700, currency_code: "inr", lead_time_days: 6, notes: null,
      firm_until: null, submitted_at: null, from_rate_card: null, accepted_at: null, production_run_id: null, job: null, bill: null,
    },
  ],
}

/** What the plan route says. A number is a refusal with that status. */
type PlanAnswer = (materialId: string | null) => unknown | number
const byFabric: PlanAnswer = (id) => (id === "iitem_1" ? heldPlan : wovenPlan)

const open = async (page: Page, plan: PlanAnswer, width: number, height = 900) => {
  const asked: Array<string | null> = []
  const cors = {
    "access-control-allow-origin": new URL(PARTNER_UI).origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "authorization, content-type, x-publishable-api-key, *",
    "access-control-allow-methods": "*",
  }
  const answers: Array<[RegExp, unknown]> = [
    [/\/design_act\/estimate-requests/, { estimate_requests: [request], count: 1 }],
    [/\/design_act\/finished-price/, { finished_price: { currency_code: "inr", fabric_read: true, fabric: [], quotes: [] } }],
    [/\/design_act\/inventory/, { inventory_items: materials }],
    [/\/design_act\/jyt-materials/, { materials: [], count: 0 }],
    [/\/purchases\/jyt-materials/, { materials: [], ask: [], count: 0, available: true, fee_bps: 1000, gst_bps: 500, hold_days: 7, on_account: null }],
    [/\/partners\/designs\/design_act/, { design }],
    [/\/partners\/details/, { partner: { id: "p_1", name: "Sample Studio", status: "active", is_verified: true, admins: [{ id: "a_1", email: "s@example.test" }], agreements_pending: [] } }],
  ]
  await page.route(/^https?:\/\/[^/]+\/(partners|auth|web|admin)\//, (r: Route) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors })
    const url = new URL(r.request().url())
    if (url.pathname.endsWith("/design_act/plan")) {
      const id = url.searchParams.get("material_id")
      asked.push(id)
      const said = plan(id)
      return typeof said === "number"
        ? r.fulfill({ status: said, json: { message: "No" }, headers: cors })
        : r.fulfill({ json: said, headers: cors })
    }
    return r.fulfill({ json: answers.find(([m]) => m.test(url.pathname))?.[1] ?? {}, headers: cors })
  })
  await page.route(`${PHOTOS}/**`, (r) => {
    const n = Number(r.request().url().match(/-(\d)\.jpg/)?.[1] ?? 1)
    const hue = r.request().url().includes("swatch") ? n * 110 : 30 + n * 12
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="100%" height="100%" fill="hsl(${hue} 35% 72%)"/></svg>`
    return r.fulfill({ body: svg, contentType: "image/svg+xml" })
  })
  await page.addInitScript(() => {
    localStorage.setItem("partner_ui_auth_token", `x.${btoa(JSON.stringify({ exp: 4102444800, actor_id: "p_1" }))}.x`)
    localStorage.setItem("lng", "en")
  })
  await page.setViewportSize({ width, height })
  await page.goto(`${PARTNER_UI}/designs/design_act`)
  await expect(page.locator(".jyt-tile").first()).toBeVisible({ timeout: 60_000 })
  return asked
}

const step = (page: Page, id: string) => page.locator(`[data-step=${id}]`)
/** Where every tile and row is, against the board, so scrolling does not count. */
const places = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector("[data-testid=design-board]")!.getBoundingClientRect()
    return [...document.querySelectorAll(".jyt-tile, .jyt-step, .jyt-partner, .jyt-tile img")].map((e) => {
      const b = e.getBoundingClientRect()
      return [b.x - top.x, b.y - top.y, b.width, b.height].map((n) => Math.round(n * 10) / 10).join(",")
    })
  })
/** Tiles by how clearly they show now, once the fade is over. */
const shown = async (page: Page, faded: boolean) => {
  await page.waitForTimeout(300)
  return page.locator(".jyt-tile").evaluateAll(
    (els, faded) => els.filter((e) => (Number(getComputedStyle(e).opacity) < 0.9) === faded).map((e) => e.getAttribute("data-tile")).sort(),
    faded
  )
}
const WEAVE_TILES = ["material-line_2", "partner-weaver_1", "time"]

test.describe("Design page: activities beside the moodboard @partnerui", () => {
  test.setTimeout(120_000)

  test("fabric held at the maker: no weaving and no fabric courier", async ({ page }) => {
    await open(page, () => heldPlan, 1280)
    const full = page.getByTestId("phase-full")
    await expect(full).toContainText("Needs 120 m, 120 m at Neemstitch")
    await expect(full).toContainText("The fabric for all of it is at the maker.")
    await expect(full).toContainText("Make 60 pieces")
    await expect(page.getByTestId("design-activities")).not.toContainText(/weav|Send the fabric|Order the fabric/i)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/held-1280.png`, fullPage: true })
  })

  test("fabric to weave: the extra steps, their days and the metres; the chips give way to the list", async ({ page }) => {
    await open(page, () => wovenPlan, 1280)
    const full = page.getByTestId("phase-full")
    await expect(full).toContainText("Needs 105 m, 12 m at Neemstitch, 93 m to weave")
    await expect(full).toContainText("6 can be made now. 54 wait for weaving, 20 to 30 days.")
    await expect(full).toContainText("Not known yet: courier time for the fabric, courier time to you.")
    await expect(page.getByTestId("total-full")).toHaveText("52 to 62 days to go")
    await expect(page.getByTestId("total-sample")).toHaveText("Total time not known yet")
    expect(await full.locator("[data-step]").evaluateAll((els) => els.map((e) => e.getAttribute("data-step")))).toEqual([
      "s_order", "s_weave", "s_fabric_courier", "s_count", "s_make", "s_deliver", "s_check",
    ])
    await expect(step(page, "s_weave")).toContainText("Oakloom · 20 to 30 days")
    await expect(step(page, "s_fabric_courier")).toContainText("Days not known yet")
    await expect(page.getByTestId("design-next-step").locator("ol")).toHaveCount(0)
    const partners = page.getByTestId("design-partners")
    for (const name of ["Oakloom", "Neemstitch", "JYT"]) await expect(partners).toContainText(name)
    // What the board already did is still there, the prices above the list.
    for (const name of ["Prices from makers", "Materials", "The work"]) await expect(page.getByRole("heading", { name })).toBeVisible()
    await expect(page.getByRole("button", { name: "Accept this price" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Show as a list" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Add to the board" })).toBeVisible()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/weave-1280.png`, fullPage: true })
  })

  test("the mouse lights up an activity and its tiles, both ways, and nothing moves", async ({ page }) => {
    await open(page, () => wovenPlan, 1280, 1800)
    const before = await places(page)
    expect(before.length).toBeGreaterThan(20)
    expect(await shown(page, true)).toEqual([])

    await step(page, "s_weave").hover()
    expect(await shown(page, false)).toEqual(WEAVE_TILES)
    expect(await places(page)).toEqual(before)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/weave-1280-hover.png`, fullPage: true })

    // A tile leads to its own activity.
    await page.locator("[data-tile=partner-weaver_1].jyt-tile").hover()
    await expect(step(page, "s_order")).toHaveAttribute("data-lit", "")
    await expect(page.locator("[data-step][data-lit]")).toHaveCount(1)
    expect(await places(page)).toEqual(before)

    // A tile no activity is about fades nothing, nor does a courier's trip.
    await page.locator("[data-tile=moodboard]").hover()
    expect(await shown(page, true)).toEqual([])
    await step(page, "s_sample_courier").hover()
    await expect(step(page, "s_sample_courier")).toHaveAttribute("data-lit", "")
    expect(await shown(page, true)).toEqual([])

    await step(page, "s_weave").hover()
    await page.getByRole("heading", { name: "Collar shirt" }).hover()
    expect(await shown(page, true)).toEqual([])
    await expect(page.locator("[data-lit]")).toHaveCount(0)
    expect(await places(page)).toEqual(before)
  })

  test("the keyboard does the same, and opens the activity", async ({ page }) => {
    await open(page, () => wovenPlan, 1280, 1800)
    const before = await places(page)
    await step(page, "s_count").getByRole("button").first().focus()
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Shift+Tab")
    await expect(step(page, "s_weave").getByRole("button").first()).toBeFocused()
    expect(await shown(page, false)).toEqual(WEAVE_TILES)
    expect(await places(page)).toEqual(before)
    await page.keyboard.press("Enter")
    const drawer = page.getByRole("dialog")
    await expect(drawer.getByRole("heading", { name: "Weave the fabric" })).toBeVisible()
    await expect(drawer).toContainText("20 to 30 days. Set by JYT")
    await page.keyboard.press("Escape")
    await expect(drawer).toHaveCount(0)
    await expect(step(page, "s_weave").getByRole("button").first()).toBeFocused()
  })

  test("an activity opens with its one button; the prices are where it leads", async ({ page }) => {
    await open(page, () => wovenPlan, 1280)
    await step(page, "s_sample").click()
    const drawer = page.getByRole("dialog")
    await expect(drawer).toContainText("From the maker's price")
    await drawer.getByRole("button", { name: "See the prices" }).click()
    await expect(drawer).toHaveCount(0)
    await expect(page.getByTestId("maker-quotes")).toBeInViewport()
    await step(page, "s_sample_courier").click()
    await expect(drawer).toContainText("On the way")
    await expect(drawer.getByRole("link", { name: "Swift Parcels TEST123" })).toHaveAttribute("href", "https://example.test/TEST123")
  })

  test("choosing a fabric: enough for all, or not enough; the server gives the new steps", async ({ page }) => {
    const asked = await open(page, byFabric, 1280)
    await step(page, "s_choose").click()
    const drawer = page.getByRole("dialog")
    const blue = drawer.getByTestId("fabric-iitem_1")
    const red = drawer.getByTestId("fabric-iitem_2")
    await expect(red).toContainText("12 m at the maker, enough for 6 shirts.")
    await expect(blue).toContainText("120 m at the maker, enough for 60 shirts.")
    await expect(drawer.getByTestId("fabric-iitem_3")).toContainText("Add metres per piece to see how many this makes.")
    await expect(red.getByRole("radio")).toBeChecked()
    await expect(red).toContainText("Chosen")
    if (SHOTS) {
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${SHOTS}/choose-fabric-1280.png` })
    }

    await blue.click()
    await expect(blue.getByRole("radio")).toBeChecked()
    await expect(red).not.toContainText("Chosen")
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("design-activities")).not.toContainText(/weav/i)
    await expect(page.getByTestId("total-full")).toHaveText("30 days to go")
    expect(asked[asked.length - 1]).toBe("iitem_1")

    // Kept when the page is opened again.
    await page.reload()
    await expect(page.getByTestId("phase-full")).toContainText("Needs 120 m, 120 m at Neemstitch", { timeout: 60_000 })
    await step(page, "s_choose").click()
    await red.click()
    await expect(red.getByRole("radio")).toBeChecked()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("phase-full")).toContainText("6 can be made now. 54 wait for weaving, 20 to 30 days.")
  })

  for (const status of [404, 500]) {
    test(`no plan from the server (${status}): the board as it was, no list, no error`, async ({ page }) => {
      await open(page, () => status, 1280)
      await expect(page.getByTestId("design-activities")).toHaveCount(0)
      await expect(page.getByTestId("design-partners")).toHaveCount(0)
      await expect(page.getByTestId("design-next-step").locator("ol li")).toHaveCount(5)
      await expect(page.getByTestId("design-materials").locator(".jyt-tile")).toHaveCount(3)
      await expect(page.locator("[data-tile]")).toHaveCount(0)
      await expect(page.getByRole("alert")).toHaveCount(0)
      await page.locator(".jyt-tile").first().hover()
      expect(await shown(page, true)).toEqual([])
    })
  }

  test("a chosen fabric that is gone: asked again without it", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("jyt:partner:plan-fabric:design_act", "iitem_gone"))
    const asked = await open(page, (id) => (id ? 404 : wovenPlan), 1280)
    await expect(page.getByTestId("phase-full")).toContainText("Weave the fabric")
    expect(asked).toEqual(["iitem_gone", null])
  })

  for (const width of [1380, 1280, 768, 390]) {
    test(`fits ${width} px: no sideways scroll, no words cut off`, async ({ page }) => {
      await open(page, () => wovenPlan, width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      const cut = await page.locator(".jyt-tile, .jyt-step, .jyt-step *, .jyt-partner").evaluateAll((els) =>
        els.filter((e) => e.clientHeight && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)).map((e) => e.textContent)
      )
      expect(cut).toEqual([])
      // Beside each other when there is room, the list first when there is not.
      const [list, board] = [await page.getByTestId("design-activities").boundingBox(), await page.locator(".jyt-board").boundingBox()]
      if (width >= 1280) expect(board!.x).toBeGreaterThan(list!.x + list!.width)
      else expect(board!.y).toBeGreaterThanOrEqual(list!.y + list!.height)
    })
  }

  test("asked for less motion: the fade is instant", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, () => wovenPlan, 1280)
    expect(await page.locator(".jyt-tile").first().evaluate((e) => getComputedStyle(e).transitionProperty + getComputedStyle(e).transitionDuration)).toMatch(/none|0s/)
  })
})

test.describe("Design page on a phone: activities by touch @partnerui", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test.setTimeout(120_000)

  test("a tap selects, a second tap clears, nothing moves; the arrow opens", async ({ page }) => {
    await open(page, () => wovenPlan, 390, 844)
    const before = await places(page)
    const weave = step(page, "s_weave").getByRole("button").first()
    await weave.tap()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    expect(await shown(page, false)).toEqual(WEAVE_TILES)
    expect(await places(page)).toEqual(before)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/weave-390-tapped.png`, fullPage: true })
    await weave.tap()
    expect(await shown(page, true)).toEqual([])
    expect(await places(page)).toEqual(before)

    // The words on a tile select its activity; a tile's own link still opens.
    await page.locator("[data-tile=time]").tap()
    await expect(step(page, "s_weave")).toHaveAttribute("data-lit", "")
    await page.locator("[data-tile=time]").tap()
    await expect(page.locator("[data-lit]")).toHaveCount(0)

    const arrow = page.getByRole("button", { name: "Open Weave the fabric" })
    const box = await arrow.boundingBox()
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44)
    await arrow.tap()
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Weave the fabric" })).toBeVisible()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/weave-390-open.png` })
  })
})
