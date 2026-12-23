import { test, expect, Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * Where a design's reference images live on the partner's design page.
 *
 * Two layouts, one promise. Since #2947 the design's OWNER lands on the board:
 * the photos are its first tiles, straight under the header and the next step.
 * "Show as a list" brings back the list, where the photos ride in the header
 * card beside the design's name (they moved there out of a sidebar card of
 * their own). In both, the promise is the same: the photos are at the top of
 * the page, they open the preview, the way to manage them is at hand, there is
 * no separate "Media" card, and the material is still on the page.
 *
 * What this proves that a unit test cannot: every claim here is about where
 * things are on a rendered page and whether anything was lost in a move.
 *
 * The material is asserted PRESENT on purpose. Two cards were discussed for
 * removal and only one went; a spec that checks the deletion without checking
 * the survivor would pass just as happily if both had gone.
 *
 * Not covered here: a partner merely ASSIGNED a design (not its owner) gets no
 * board and no owner header; the strip is rendered separately for them. The
 * fixture partner owns the design, so that page is not opened by this spec.
 *
 * @partnerui — needs the partner-UI dev server on :5173 and a seeded partner.
 * Run locally with:
 *   (cd apps/partner-ui && pnpm dev) &
 *   pnpm --filter @jyt/backend e2e:test -- partner-design-media-strip
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"

type Seed = {
  layoutEmail: string
  layoutPassword: string
  layoutDesignId: string
  layoutDesignName: string
  layoutMaterialTitle: string
}

let seed: Seed

test.describe("Partner design detail: media rides in the header @partnerui", () => {
  test.beforeAll(() => {
    if (!fs.existsSync(SEED_FILE)) {
      throw new Error(
        `E2E seed file not found at ${SEED_FILE}. Run "pnpm e2e:seed" first.`
      )
    }
    seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))
    if (!seed.layoutDesignId || !seed.layoutEmail) {
      throw new Error(
        "E2E seed missing the design-detail layout fixture — re-run the seed."
      )
    }
  })

  const login = async (page: Page) => {
    await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.layoutEmail)
    await page.locator('input[name="password"]').fill(seed.layoutPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForFunction(
      () => !!localStorage.getItem("partner_ui_auth_token"),
      { timeout: 15_000 }
    )
  }

  const openDesign = async (page: Page) => {
    await login(page)
    await page.goto(`${PARTNER_UI}/designs/${seed.layoutDesignId}`, {
      waitUntil: "domcontentloaded",
    })
    await expect(
      page.getByText(seed.layoutDesignName, { exact: false }).first()
    ).toBeVisible({ timeout: 30_000 })
    await page.waitForLoadState("networkidle")
  }

  const thumbsOf = (page: Page) => page.locator('a[href$="media-preview"] img')

  const top = async (locator: ReturnType<Page["locator"]>) => {
    await expect(locator).toBeVisible()
    const box = await locator.boundingBox()
    expect(box).not.toBeNull()
    return box!.y
  }

  test("board (the owner's default): the photos are the first tiles, and managing them is one menu away", async ({
    page,
  }) => {
    await openDesign(page)
    await expect(page.getByTestId("design-board")).toBeVisible()

    // 1. The photos rendered, with real images, and each opens the preview.
    const thumbs = thumbsOf(page)
    await expect(thumbs.first()).toBeVisible()
    expect(await thumbs.count()).toBeGreaterThan(0)

    // 2. …at the top of the board: above the stages of work, which is
    //    everything else on the page.
    const workHeading = page.getByRole("heading", { name: /^the work$/i })
    expect(await top(thumbs.first())).toBeLessThan(await top(workHeading))

    // 3. The way to add or manage photos is in the board's own menu, and it
    //    goes to the media manager.
    await page.getByRole("button", { name: /add to the board/i }).click()
    const manage = page.getByRole("menuitem", { name: /photos/i })
    await expect(manage).toBeVisible()
    await expect(manage).toHaveAttribute("href", new RegExp(`/designs/${seed.layoutDesignId}/media$`))
    await page.keyboard.press("Escape")

    // 4. No standalone Media CARD.
    await expect(page.getByRole("heading", { name: /^media$/i })).toHaveCount(0)

    // 5. …and the material is still here, as a tile.
    await expect(
      page.getByText(seed.layoutMaterialTitle, { exact: false }).first()
    ).toBeVisible()
  })

  test("list view: the thumbnails are inside the header card, not a card of their own", async ({
    page,
  }) => {
    await openDesign(page)
    await page.getByRole("button", { name: /show as a list/i }).click()
    await expect(page.getByTestId("design-board")).toHaveCount(0)

    // 1. The strip rendered, with real images.
    const thumbs = thumbsOf(page)
    await expect(thumbs.first()).toBeVisible()
    expect(await thumbs.count()).toBeGreaterThan(0)

    // 2. …in the header card: beside the link that manages them, and above
    //    every other section. The Materials card is the anchor; it sits well
    //    down the page, where the old sidebar Media card was level with it.
    const manage = page.getByRole("link", { name: /manage|add media/i }).first()
    await expect(manage).toBeVisible()
    const material = page.getByText(seed.layoutMaterialTitle, { exact: false }).first()
    const thumbY = await top(thumbs.first())
    expect(thumbY).toBeLessThan(await top(material))
    expect(Math.abs(thumbY - (await top(manage)))).toBeLessThan(80)

    // 3. The standalone Media CARD is gone.
    await expect(page.getByRole("heading", { name: /^media$/i })).toHaveCount(0)

    // 4. The choice of view is remembered.
    await page.reload({ waitUntil: "domcontentloaded" })
    await expect(manage).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId("design-board")).toHaveCount(0)
  })

  test("the photos survive at phone width, in both views", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDesign(page)

    // Nothing may push the page into a horizontal scroll: the board stacks to
    // one column, and the list's strip wraps.
    const overflows = () =>
      page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)

    // Board: still the first tiles on a phone, where the tiles stack and
    // "further down the page" costs the most.
    const thumbs = thumbsOf(page)
    const workHeading = page.getByRole("heading", { name: /^the work$/i })
    expect(await top(thumbs.first())).toBeLessThan(await top(workHeading))
    expect(await overflows()).toBe(false)

    // List: still in the header.
    await page.getByRole("button", { name: /show as a list/i }).click()
    await expect(page.getByTestId("design-board")).toHaveCount(0)
    const material = page.getByText(seed.layoutMaterialTitle, { exact: false }).first()
    expect(await top(thumbsOf(page).first())).toBeLessThan(await top(material))
    expect(await overflows()).toBe(false)
  })
})
