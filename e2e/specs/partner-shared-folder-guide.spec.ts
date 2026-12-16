import { test, expect, type Page } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * Shared folders, as a partner sees them, and how an admin shares one.
 *
 * Proves in the browser that a folder assigned to a person who is linked to a
 * partner shows up in that partner's portal, opens, and takes comments. It
 * also writes the screenshots for the web-jyt guide
 * "Upload to a shared folder" (docs-img/guides/shared-folders/*.png).
 * Nothing is uploaded to S3: the seed's photos are public URLs.
 *
 * @partnerui. Needs the backend on :9000 and the partner UI on :5173:
 *   pnpm --filter @jyt/backend dev
 *   (cd apps/partner-ui && pnpm dev)
 *   pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-shared-folder.ts
 *   cd apps/backend && npx playwright test --config=../../e2e/playwright.config.ts partner-shared-folder-guide
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-shared-folder-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const ADMIN = process.env.E2E_BACKEND_URL || "http://localhost:9000"
const SHOTS = path.resolve(__dirname, "../screenshots/shared-folders")

const hasSeed = fs.existsSync(SEED_FILE)
const seed = hasSeed ? JSON.parse(fs.readFileSync(SEED_FILE, "utf-8")) : ({} as any)

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false })

/** Screenshot just the card (container) that holds `heading`. */
const cardShot = async (page: Page, heading: string, name: string) => {
  const card = page
    .getByText(heading, { exact: true })
    .first()
    .locator("xpath=ancestor::div[contains(@class,'shadow-elevation-card-rest') or contains(@class,'rounded-lg')][1]")
  await card.scrollIntoViewIfNeeded()
  await card.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

/** Wait for every photo on the page to finish loading. */
const photosLoaded = (page: Page) =>
  page.waitForFunction(
    () => Array.from(document.images).filter((i) => i.src.includes("automatica")).every((i) => i.complete && i.naturalWidth > 0),
    undefined,
    { timeout: 30_000 }
  )

test.describe("Shared folders: partner upload guide @partnerui", () => {
  test.skip(!hasSeed, "run e2e-seed-shared-folder.ts first")
  test.describe.configure({ mode: "serial" })

  test.beforeAll(() => {
    fs.mkdirSync(SHOTS, { recursive: true })
  })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 739 })
  })

  const partnerLogin = async (page: Page) => {
    await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.partnerEmail)
    await page.locator('input[name="password"]').fill(seed.partnerPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), { timeout: 15_000 })
  }

  const adminLogin = async (page: Page) => {
    await page.goto(`${ADMIN}/app/login`, { waitUntil: "networkidle" })
    await page.locator('input[name="email"]').fill(seed.adminEmail)
    await page.locator('input[name="password"]').fill(seed.adminPassword)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 30_000 })
  }

  test("admin: the people linked to the partner", async ({ page }) => {
    await adminLogin(page)
    await page.goto(`${ADMIN}/app/partners/${seed.partnerId}`)
    const person = page.getByText("Salma Khatun").first()
    await expect(person).toBeVisible({ timeout: 30_000 })
    // the People card: the innermost box holding its "Link Person" button and a person
    const card = page
      .locator("div")
      .filter({ has: page.getByRole("button", { name: "Link Person" }) })
      .filter({ hasText: "Salma Khatun" })
      .last()
    await card.scrollIntoViewIfNeeded()
    await card.screenshot({ path: path.join(SHOTS, "01-admin-partner-people.png") })
  })

  test("admin: the folder and who it is assigned to", async ({ page }) => {
    await adminLogin(page)
    await page.goto(`${ADMIN}/app/medias/${seed.folderId}`)
    await expect(page.getByText("Assigned People").first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("Rehana Begum").first()).toBeVisible()
    await cardShot(page, "Assigned People", "02-admin-folder-assigned")

    // The assign dialog, opened and CANCELLED.
    await page.getByRole("button", { name: /Assign/ }).first().click()
    await expect(page.getByText("Assign People to Folder")).toBeVisible()
    await page.waitForTimeout(800) // let the drawer finish sliding in
    await shot(page, "03-admin-assign-dialog")
    await page.getByRole("button", { name: "Cancel" }).click()
  })

  test("partner: the folder shows under Shared Folders", async ({ page }) => {
    await partnerLogin(page)
    await page.goto(`${PARTNER_UI}/shared-folders`)
    const row = page.getByText(seed.folderName).first()
    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("Rehana Begum").first()).toBeVisible()
    await shot(page, "04-partner-folder-list")
  })

  test("partner: inside the folder, the upload box and the files", async ({ page }) => {
    await partnerLogin(page)
    await page.goto(`${PARTNER_UI}/shared-folders/${seed.folderId}`)
    await expect(page.getByText("Drop files here or click to browse")).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/3 files/).first()).toBeVisible()
    await photosLoaded(page)
    await shot(page, "05-partner-folder-detail")
  })

  test("partner: open a photo and leave a comment", async ({ page }) => {
    await partnerLogin(page)
    await page.goto(`${PARTNER_UI}/shared-folders/${seed.folderId}`)
    await expect(page.getByText("Drop files here or click to browse")).toBeVisible({ timeout: 30_000 })
    // The tile's chat icon is not an accessible button; open the photo's own
    // page (the same route the icon goes to).
    const mediaId = await page.evaluate(async ({ folderId, backend }) => {
      const token = localStorage.getItem("partner_ui_auth_token")
      const r = await fetch(`${backend}/partners/shared-folders/${folderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const j = await r.json()
      return (j.folder?.media_files || j.shared_folder?.media_files || [])[0]?.id
    }, { folderId: seed.folderId, backend: ADMIN })
    expect(mediaId).toBeTruthy()
    await page.goto(`${PARTNER_UI}/shared-folders/${seed.folderId}/media/${mediaId}`)
    // The comment panel renders twice (one copy hidden by CSS): type into the
    // visible one and submit with its own Cmd/Ctrl+Enter shortcut.
    const boxes = page.getByPlaceholder("Write a comment...")
    await expect(boxes.first()).toBeAttached({ timeout: 15_000 })
    // the copy in the panel on the right of the screen is the real one
    let box = boxes.first()
    for (const b of await boxes.all()) {
      const bb = await b.boundingBox()
      if (bb && bb.x > 1000 && bb.y < 739) box = b
    }
    await box.click()
    await page.keyboard.type("Stitch spacing looks even. Please send one of the border too.")
    await page.keyboard.press("ControlOrMeta+Enter")
    // Posted = the empty state is gone and the box is cleared (the box itself
    // holds the same words while it sends, so the text alone proves nothing).
    await expect(page.getByText("No comments yet. Be the first to comment.").filter({ visible: true })).toHaveCount(0, { timeout: 15_000 })
    await expect(box).toHaveValue("")
    await photosLoaded(page)
    await page.waitForTimeout(500)
    await shot(page, "06-partner-comment")
  })
})
