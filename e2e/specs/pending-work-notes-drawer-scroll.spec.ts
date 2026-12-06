import { test, expect } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

import { expectCanScrollToLastItem } from "../helpers/scroll"

const SEED_FILE = path.resolve(
  __dirname,
  "../../apps/backend",
  process.env.E2E_SEED_FILE || ".e2e-seed.json"
)

/**
 * The Pending work board's Notes drawer scrolls (founder, 2026-12-06: "notes
 * don't scroll inside the drawer" at /app/queues/pending-work?node=notes).
 *
 * The spec files enough notes of its own to outgrow the drawer, opens the
 * Notes box, and wheels until its LAST note is inside the drawer. Before the
 * fix the drawer body had no overflow rule, so the last note stayed below the
 * drawer's bottom edge however far you scrolled. Its notes are closed again
 * afterwards, so the board on a reused database does not fill up.
 */
test.describe("Pending work — Notes drawer scrolls", () => {
  let seed: { email: string; password: string }
  const run = `scroll-${Date.now()}`
  const NOTES = 30
  const created: string[] = []

  test.beforeAll(() => {
    if (!fs.existsSync(SEED_FILE)) {
      throw new Error(`E2E seed file not found at ${SEED_FILE}. Run "pnpm e2e:seed" first.`)
    }
    seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))
  })

  test.afterEach(async ({ page }) => {
    for (const id of created.splice(0)) {
      await page.request.post(`/admin/work-notes/${id}`, { data: { status: "done" } }).catch(() => undefined)
    }
  })

  test("the last note can be scrolled into the drawer", async ({ page }) => {
    await page.goto("/app/login")
    await page.locator('input[name="email"]').waitFor({ timeout: 60000 })
    await page.locator('input[name="email"]').fill(seed.email)
    await page.locator('input[name="password"]').fill(seed.password)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(/\/app\/(?!login)/, { timeout: 15000 })

    // page.request shares the logged-in session cookie.
    for (let i = 1; i <= NOTES; i++) {
      const label = `${run} note ${String(i).padStart(2, "0")}`
      const res = await page.request.post("/admin/work-notes", { data: { body: label } })
      expect(res.status(), await res.text()).toBe(201)
      created.push((await res.json()).work_note.id)
    }

    await page.goto("/app/queues/pending-work?node=notes")
    const drawer = page.getByRole("dialog")
    await expect(drawer).toBeVisible({ timeout: 30000 })
    // Newest first or oldest first, one of the two ends is ours: wait for
    // both to be in the DOM before deciding which is the last row.
    const first = drawer.getByText(`${run} note 01`, { exact: false })
    const lastLabel = `${run} note ${String(NOTES).padStart(2, "0")}`
    const last = drawer.getByText(lastLabel, { exact: false })
    await expect(first).toBeAttached({ timeout: 15000 })
    await expect(last).toBeAttached()

    const firstY = (await first.boundingBox())!.y
    const lastY = (await last.boundingBox())!.y
    const bottomMost = firstY > lastY ? first : last

    await expectCanScrollToLastItem(page, drawer, bottomMost)
  })
})
