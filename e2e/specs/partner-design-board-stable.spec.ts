import { expect, Page, Route, test } from "@playwright/test"

/**
 * The design board keeps still.
 *
 * Founder, 2026-12-30: "the media keeps jumping around and flickers". The board
 * is built from five reads and up to ten photos that arrive one after another;
 * every tile must stay where it was first drawn, and a photo once seen must
 * never go blank again. A recorder in the page looks at every frame, so a jump
 * that settles before a screenshot still fails.
 *
 * Every answer and every photo is made up here and slowed down on purpose: no
 * seed, no backend, nothing fetched from the real photo host.
 *
 * @partnerui — needs the partner UI on :5173.
 */

const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const PHOTOS = "https://automatic.jaalyantra.com"
const LONG = "Handwoven slub linen with a very long name that has to wrap over several lines to be read whole"

const material = (n: number, name: string) => ({
  id: `line_${n}`,
  inventory_item_id: `iitem_${n}`,
  planned_quantity: 2.5,
  inventory_item: {
    id: `iitem_${n}`,
    title: name,
    raw_materials: { name, unit_of_measure: "Meter", media: { files: [`${PHOTOS}/swatch-${n}.jpg`] } },
  },
})
const materials = [LONG, "Blue cotton", "Red cotton", "White muslin", "Grey wool"].map((name, i) => material(i + 1, name))

const design = {
  id: "design_board",
  name: "Collar shirt",
  is_owner: true,
  status: "Conceptual",
  description: "A plain shirt.\nTwo pockets.",
  media_files: [1, 2, 3].map((n) => ({ id: `photo_${n}`, url: `${PHOTOS}/photo-${n}.jpg` })),
  size_sets: [{ size_label: "M", measurements: { chest: 96 } }],
  inventory_items: materials.map((m) => m.inventory_item),
}

const estimate = (n: number, state: string, unit: number | null) => ({
  response_id: `resp_${n}`,
  maker: { id: `maker_${n}`, name: ["Neemstitch", "Oakthread", "Fernhem"][n - 1] },
  state,
  verdict: unit ? "can_make" : null,
  quantity: unit ? 20 : null,
  unit: "piece",
  unit_price: unit,
  setup_fee: null,
  total: unit ? unit * 20 : null,
  currency_code: "inr",
  lead_time_days: unit ? 12 : null,
  notes: null,
  firm_until: null,
  submitted_at: null,
  from_rate_card: null,
  accepted_at: null,
  production_run_id: null,
  job: null,
  bill: null,
})
const requests = [
  {
    id: "req_1",
    status: "open",
    facets: { technique: "stitching", quantity: 20, materials: [{ name: "Blue cotton", source: "jyt" }] },
    note: null,
    reference_media_ids: [],
    created_at: "2026-12-01T00:00:00.000Z",
    after_request_id: null,
    estimates: [estimate(1, "firm", 700), estimate(2, "firm", 650), estimate(3, "awaiting", null)],
  },
]
const offers = {
  materials: materials.slice(0, 3).map((m) => ({ id: m.inventory_item_id, title: m.inventory_item.title, unit_price: 100, currency_code: "inr", unit: "Meter", photos: [], jyt: { available_quantity: 50 } })),
  ask: [{ id: "iitem_4", title: "White muslin", photos: [], why: "no_stock" }],
  count: 3,
  available: true,
  fee_bps: 1000,
  gst_bps: 500,
  hold_days: 7,
  on_account: null,
}
const finished = {
  currency_code: "inr",
  fabric_read: true,
  fabric: [],
  quotes: [{ response_id: "resp_1", request_id: "req_1", quantity: 20, making: 14000, first_stage: true, fabric: [], fabric_total: 3000, fabric_elsewhere: 0, finished_total: 17000, per_piece: 850 }],
}

/** Answers in the order that used to hurt: requests, then materials, then JYT's prices. */
const ANSWERS: Array<[RegExp, unknown, number]> = [
  [/\/partners\/designs\/design_board\/estimate-requests/, { estimate_requests: requests, count: 1 }, 700],
  [/\/partners\/designs\/design_board\/finished-price/, { finished_price: finished }, 700],
  [/\/partners\/designs\/design_board\/inventory/, { inventory_items: materials }, 1300],
  [/\/partners\/designs\/design_board\/jyt-materials/, { materials: [], count: 0 }, 400],
  [/\/partners\/purchases\/jyt-materials/, offers, 2200],
  [/\/partners\/designs\/design_board/, { design }, 100],
  [/\/partners\/work-messages/, { role: "producer", messages: [], can_message: { allowed: false }, can_remind: { allowed: false } }, 0],
  [/\/partners\/makers\//, { samples: [], rates: [] }, 0],
  [/\/partners\/details/, { partner: { id: "p_1", name: "Rina", status: "active", is_verified: true, admins: [{ id: "a_1", email: "r@example.test" }], agreements_pending: [] } }, 0],
]

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const stub = async (page: Page, seen: string[]) => {
  const cors = (r: Route) => ({
    "access-control-allow-origin": new URL(PARTNER_UI).origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "authorization, content-type, x-publishable-api-key, *",
    "access-control-allow-methods": "*",
  })
  await page.route(/^https?:\/\/[^/]+\/(partners|auth|web|admin)\//, async (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors(r) })
    const url = r.request().url()
    const [, body, delay] = ANSWERS.find(([m]) => m.test(url)) ?? [null, {}, 0]
    seen.push(url)
    await wait(delay)
    return r.fulfill({ json: body, headers: cors(r) }).catch(() => undefined)
  })
  await page.route(`${PHOTOS}/**`, async (r) => {
    const url = r.request().url()
    const n = Number(url.match(/-(\d)\.jpg/)?.[1] ?? 1)
    await wait(300 + n * 450)
    // One small copy cannot be made: the photo itself is shown instead.
    if (url.includes("/cdn-cgi/") && url.includes("swatch-3")) return r.fulfill({ status: 404 }).catch(() => undefined)
    const [w, h] = url.includes("swatch") ? [899, 1599] : [3000, 4000]
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${n * 60} 50% 60%)"/></svg>`
    return r.fulfill({ body: svg, contentType: "image/svg+xml" }).catch(() => undefined)
  })
}

/** Looks at every frame: where each tile is, and whether each photo can be seen. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem("partner_ui_auth_token", `x.${btoa(JSON.stringify({ exp: 4102444800, actor_id: "p_1" }))}.x`)
    localStorage.setItem("lng", "en")
    const rec = { places: {} as Record<string, string>, moved: [] as string[], blanked: [] as string[], photos: {} as Record<string, boolean> }
    ;(window as any).__board = rec
    const nameOf = (el: Element) =>
      el.getAttribute("aria-label") ?? el.querySelector(".txt-compact-small-plus")?.textContent ?? el.textContent ?? ""
    const look = () => {
      const scroll = document.querySelector("[data-testid=design-board]")?.getBoundingClientRect()
      document.querySelectorAll(".jyt-tile").forEach((el) => {
        const key = nameOf(el)
        const b = el.getBoundingClientRect()
        const at = [b.x, b.y - (scroll?.y ?? 0), b.width, b.height].map(Math.round).join(",")
        if (rec.places[key] === undefined) rec.places[key] = at
        else if (rec.places[key] !== at) {
          rec.moved.push(`${key}: ${rec.places[key]} -> ${at}`)
          rec.places[key] = at
        }
        const img = el.querySelector("img")
        const visible = !!img && img.complete && img.naturalWidth > 0 && getComputedStyle(img).opacity === "1"
        if (rec.photos[key] && !visible) rec.blanked.push(key)
        if (img || rec.photos[key]) rec.photos[key] = visible
      })
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })

const record = (page: Page) => page.evaluate(() => (window as any).__board as { places: Record<string, string>; moved: string[]; blanked: string[]; photos: Record<string, boolean> })

const allPhotosShown = async (page: Page) => {
  // Photos below the fold load when they are reached.
  for (const img of await page.locator(".jyt-tile img").all()) await img.scrollIntoViewIfNeeded()
  await expect.poll(async () => Object.values((await record(page)).photos).filter(Boolean).length, { timeout: 20_000 }).toBe(8)
}

const still = async (page: Page) => {
  const r = await record(page)
  expect(r.moved, "tiles that changed place or size").toEqual([])
  expect(r.blanked, "photos that went blank again").toEqual([])
}

test.describe("Partner design board keeps still @partnerui", () => {
  test.setTimeout(90_000)

  for (const [width, height] of [
    [1380, 900],
    [1240, 900],
    [900, 900],
    [390, 844],
  ]) {
    test(`slow answers and slow photos, ${width} px: nothing moves, nothing blinks`, async ({ page }) => {
      const seen: string[] = []
      await stub(page, seen)
      await watch(page)
      await page.setViewportSize({ width, height })
      await page.goto(`${PARTNER_UI}/designs/design_board`)
      await expect(page.locator(".jyt-tile").first()).toBeVisible({ timeout: 30_000 })
      await allPhotosShown(page)
      // The recorder saw the whole board: 3 photos, 5 materials, sizes, notes, moodboard.
      expect(Object.keys((await record(page)).places).length).toBeGreaterThanOrEqual(11)
      await still(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    })
  }

  test("read again after a while, and a window opened and closed over it: still nothing moves", async ({ page }) => {
    const seen: string[] = []
    await page.clock.install()
    await stub(page, seen)
    await watch(page)
    await page.setViewportSize({ width: 1380, height: 900 })
    await page.goto(`${PARTNER_UI}/designs/design_board`)
    await expect(page.locator(".jyt-tile").first()).toBeVisible({ timeout: 30_000 })
    await allPhotosShown(page)

    const before = seen.length
    await page.clock.fastForward(120_000)
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"))
      window.dispatchEvent(new Event("online"))
      document.dispatchEvent(new Event("visibilitychange"))
    })
    await expect.poll(() => seen.slice(before).filter((u) => u.includes("design_board")).length).toBeGreaterThanOrEqual(4)
    await page.waitForTimeout(3500)

    await page.getByRole("button", { name: "Read the full price" }).first().click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByRole("link", { name: "Open reference photo 2" }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.waitForTimeout(500)
    await still(page)
  })

  for (const [width, height] of [
    [1380, 900],
    [390, 844],
  ]) {
    test(`materials have their own part, apart from the photos, ${width} px`, async ({ page }) => {
      await stub(page, [])
      await watch(page)
      await page.setViewportSize({ width, height })
      await page.goto(`${PARTNER_UI}/designs/design_board`)
      const part = page.getByTestId("design-materials")
      const cards = part.locator(".jyt-tile")
      await expect(cards).toHaveCount(5, { timeout: 30_000 })
      await expect(page.locator(".jyt-grid .jyt-tile")).toHaveCount(3)
      await expect(part.getByRole("heading", { name: "Materials" })).toBeVisible()
      await expect(part.getByRole("link", { name: "Add material" })).toHaveAttribute("href", "/designs/design_board/add-inventory")
      await expect(part).toContainText("does not mean a piece uses them all")
      await expect(cards.nth(0)).toContainText("2.5 m for one piece")
      await expect(cards.nth(1)).toContainText("JYT has 50 m")
      await expect(cards.nth(3)).toContainText("JYT has none in stock now")
      await expect(cards.nth(4)).not.toContainText("JYT")

      // All cards one size, no words cut off or outside the card, nothing wider than the screen.
      const boxes = await cards.evaluateAll((els) => els.map((e) => [e.clientWidth, e.clientHeight].join("x")))
      expect(new Set(boxes).size).toBe(1)
      expect(await cards.evaluateAll((els) => els.filter((e) => [...e.querySelectorAll("*"), e].some((x) => x.clientHeight && x.scrollHeight > x.clientHeight + 1)).map((e) => e.textContent))).toEqual([])
      const pics = await cards.locator(".jyt-pic").evaluateAll((els) => els.map((e) => [e.clientWidth, e.clientHeight]))
      for (const [w, h] of pics) {
        expect(w).toBeGreaterThanOrEqual(110)
        expect(h).toBeGreaterThanOrEqual(150)
      }
      // Right under the photos: no empty rows between them.
      const [photos, heading] = await Promise.all([page.locator(".jyt-grid .jyt-tile").last().boundingBox(), part.boundingBox()])
      expect(heading!.y - (photos!.y + photos!.height)).toBeLessThan(40)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    })
  }

  test("prices sit above the pictures with one way to accept; a swatch shows whole and opens", async ({ page }) => {
    await stub(page, [])
    await watch(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${PARTNER_UI}/designs/design_board`)
    const quotes = page.getByTestId(/^quote-/)
    await expect(quotes).toHaveCount(2, { timeout: 30_000 })
    const [a, b, tile] = await Promise.all([quotes.nth(0).boundingBox(), quotes.nth(1).boundingBox(), page.locator(".jyt-tile").first().boundingBox()])
    expect(a!.x).toBe(b!.x)
    expect(b!.y).toBeGreaterThan(a!.y + a!.height)
    expect(tile!.y).toBeGreaterThan(b!.y + b!.height)
    await expect(quotes.nth(0)).toContainText("Fabric is not in this price")
    await expect(page.getByRole("button", { name: "Accept this price" })).toHaveCount(2)

    const swatch = page.getByRole("button", { name: `Open the photo of ${LONG}` })
    await swatch.scrollIntoViewIfNeeded()
    expect(await swatch.locator("img").evaluate((i) => getComputedStyle(i).objectFit)).toBe("contain")
    // Nothing in any tile is cut off.
    const cut = await page.locator(".jyt-tile").evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent))
    expect(cut).toEqual([])
    await swatch.click()
    await expect(page.getByRole("dialog").getByRole("img", { name: LONG })).toBeVisible()
  })
})
