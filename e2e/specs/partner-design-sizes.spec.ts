import { APIResponse, expect, Page, test } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

/**
 * A producer changes the sizes of their own design, through the real portal and
 * the real server: what is saved is read back from the server every time.
 *
 * @partnerui — needs the partner UI on :5173 and the seed (`pnpm e2e:seed`).
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"
const BACKEND = process.env.E2E_BACKEND_URL || "http://localhost:9000"

type Login = { id: string; email: string; password: string }
type Seed = { producer: Login; maker: Login; olderId: string; emptyId: string }
let seed: Seed

const signIn = async (page: Page, who: Login) => {
  await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
  await page.locator('input[name="email"]').fill(who.email)
  await page.locator('input[name="password"]').fill(who.password)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), undefined, { timeout: 30_000 })
}

/** The server itself, as this partner. */
const server = async (page: Page, who: Login) => {
  const read = async (res: APIResponse) => {
    if (!res.ok()) throw new Error(`${res.url()}: ${res.status()} ${await res.text()}`)
    return res.json()
  }
  const { token } = await read(
    await page.request.post(`${BACKEND}/auth/partner/emailpass`, { data: { email: who.email, password: who.password } })
  )
  const headers = { Authorization: `Bearer ${token}` }
  return {
    sizes: async (id: string) => {
      const { design } = await read(await page.request.get(`${BACKEND}/partners/designs/${id}`, { headers }))
      const sets = Object.fromEntries((design.size_sets ?? []).map((s: any) => [s.size_label, s.measurements]))
      return Object.keys(sets).length ? sets : design.custom_sizes ?? {}
    },
    put: (id: string, size_sets: unknown) => page.request.put(`${BACKEND}/partners/designs/${id}`, { headers, data: { size_sets } }),
    post: (url: string, data: unknown) => page.request.post(`${BACKEND}${url}`, { headers, data }),
  }
}

const openForm = async (page: Page, id: string, link = "Edit sizes") => {
  await page.goto(`${PARTNER_UI}/designs/${id}`)
  await page.getByRole("link", { name: link }).first().click({ timeout: 60_000 })
  await expect(page.getByRole("heading", { name: "Sizes", exact: true }).last()).toBeVisible()
  return page.getByRole("dialog")
}
const save = (page: Page) => page.getByRole("button", { name: "Save sizes" }).click()
const saved = async (page: Page) => {
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30_000 })
  await expect(page.getByText("Sizes saved").first()).toBeVisible()
}

test.describe("A producer changes a design's sizes @partnerui", () => {
  // The tests change one seeded design in turn, so a second try could not start from the same place.
  test.describe.configure({ mode: "serial", retries: 0 })
  test.setTimeout(180_000)

  test.beforeAll(() => {
    if (!fs.existsSync(SEED_FILE)) throw new Error(`No seed at ${SEED_FILE}: run "pnpm e2e:seed" first`)
    seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8")).designSizes
    if (!seed?.olderId) throw new Error("The seed has no designSizes: run it again")
  })

  test("older sizes: text is shown and never dropped; a size is added, copied, changed and read back", async ({ page }) => {
    await signIn(page, seed.producer)
    const api = await server(page, seed.producer)
    const before = await api.sizes(seed.olderId)
    expect(before).toEqual({ M: { chest: 96, "collar band": 4, length: "38 in" } })

    const form = await openForm(page, seed.olderId)
    const m = form.getByRole("group", { name: "M", exact: true })
    await expect(m.getByLabel("collar band")).toHaveValue("4")
    await expect(m.getByLabel("Length")).toHaveValue("38 in")
    await expect(m).toContainText('This was saved as text: "38 in"')
    await save(page)
    await expect(page.getByText("Some boxes need a look").first()).toBeVisible()
    expect(await api.sizes(seed.olderId)).toEqual(before)

    await m.getByLabel("Length").fill("96,5")
    await form.getByRole("button", { name: "Add a size" }).click()
    await form.getByLabel("Size name").nth(1).fill("L")
    const l = form.getByRole("group", { name: "L", exact: true })
    await l.getByRole("button", { name: "Copy measurements from another size" }).click()
    await page.getByRole("menuitem", { name: "M" }).click()
    await expect(l.getByLabel("Chest")).toHaveValue("96")
    await l.getByLabel("Chest").fill("102")
    await form.getByRole("button", { name: "Hip" }).click()
    await l.getByLabel("Hip").fill("108")
    await form.getByRole("textbox", { name: "Add a measurement" }).fill("Cuff.left")
    await page.keyboard.press("Enter")
    await l.getByLabel("Cuff.left").fill("9")
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.screenshot({ path: test.info().outputPath("sizes-1280.png") })
    await save(page)
    await saved(page)

    const want = {
      M: { chest: 96, "collar band": 4, length: 96.5 },
      L: { chest: 102, "collar band": 4, length: 96.5, hip: 108, "Cuff.left": 9 },
    }
    expect(await api.sizes(seed.olderId)).toEqual(want)
    await page.reload()
    // The database keeps measurements in its own order, so only what is there is checked.
    const board = page.getByTestId("design-board")
    for (const words of [/M: .*chest 96.*L: /, /L: .*chest 102/, /L: .*hip 108/, /L: .*Cuff\.left 9/]) {
      await expect(board).toContainText(words, { timeout: 60_000 })
    }
  })

  test("a phone: a card for each size, nothing wider than the screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page, seed.producer)
    const form = await openForm(page, seed.olderId)
    await expect(form.getByLabel("Size name")).toHaveCount(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const out = await form.locator("input, button, label").evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < 0 || b.right > innerWidth + 0.5) }).map((e) => e.outerHTML.slice(0, 120))
    )
    expect(out).toEqual([])
    await page.screenshot({ path: test.info().outputPath("sizes-390.png") })
  })

  test("rename and remove, with work already sent; empty and double names are refused", async ({ page }) => {
    await signIn(page, seed.producer)
    const api = await server(page, seed.producer)
    const asked = await api.post(`/partners/designs/${seed.olderId}/estimate-requests`, {
      maker_ids: [seed.maker.id], facets: { technique: "stitching", quantity: 6 },
    })
    expect(asked.status(), await asked.text()).toBeLessThan(300)

    const form = await openForm(page, seed.olderId)
    await expect(form.getByText("Work already sent keeps its old sizes.")).toHaveCount(0)
    const names = form.getByLabel("Size name")
    const at = async (name: string) => (await names.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).indexOf(name)
    const m = await at("M")
    await names.nth(m).fill(" l ")
    await save(page)
    await expect(form.getByText("This size is already in the list.")).toBeVisible()
    await names.nth(m).fill("  ")
    await expect(form.getByText("Give this size a name.")).toBeVisible()
    await save(page)
    expect(Object.keys(await api.sizes(seed.olderId)).sort()).toEqual(["L", "M"])

    await names.nth(m).fill("Medium")
    await expect(form.getByText("Work already sent keeps its old sizes.")).toBeVisible()
    await form.getByRole("button", { name: "Remove L", exact: true }).click()
    await save(page)
    await saved(page)
    await page.reload()
    expect(await api.sizes(seed.olderId)).toEqual({ Medium: { chest: 96, "collar band": 4, length: 96.5 } })
  })

  test("someone else changed them meanwhile: said, not overwritten; leaving with changes asks first", async ({ page }) => {
    await signIn(page, seed.producer)
    const api = await server(page, seed.producer)
    const form = await openForm(page, seed.olderId)
    await form.getByLabel("Chest").fill("50")
    expect((await api.put(seed.olderId, [{ size_label: "Medium", measurements: { chest: 97 } }, { size_label: "XL", measurements: {} }])).ok()).toBe(true)
    await save(page)
    await expect(form.getByText("These sizes were changed after you opened this")).toBeVisible()
    expect(await api.sizes(seed.olderId)).toEqual({ Medium: { chest: 97 }, XL: {} })
    await expect(form.getByRole("button", { name: "Save sizes" })).toBeDisabled()
    await form.getByRole("button", { name: "Load the new sizes" }).click()
    await expect(form.getByLabel("Size name")).toHaveCount(2)
    await expect(form.getByRole("group", { name: "Medium" }).getByLabel("Chest")).toHaveValue("97")

    await form.getByRole("group", { name: "Medium" }).getByLabel("Chest").fill("98")
    await form.getByRole("button", { name: "Cancel" }).click()
    const ask = page.getByRole("alertdialog")
    await expect(ask).toContainText("unsaved changes")
    await ask.getByRole("button", { name: "Cancel" }).click()
    await expect(form.getByRole("group", { name: "Medium" }).getByLabel("Chest")).toHaveValue("98")
    await save(page)
    await saved(page)
    expect(await api.sizes(seed.olderId)).toEqual({ Medium: { chest: 98 }, XL: {} })
  })

  test("a design with no sizes: a quick start, then all of them taken away again", async ({ page }) => {
    await signIn(page, seed.producer)
    const api = await server(page, seed.producer)
    let form = await openForm(page, seed.emptyId, "Add sizes")
    await form.getByRole("button", { name: "S to XL" }).click()
    await expect(form.getByLabel("Size name")).toHaveCount(4)
    await expect(form.getByTestId("quick-sizes")).toHaveCount(0)
    await save(page)
    await saved(page)
    expect(await api.sizes(seed.emptyId)).toEqual({ S: {}, M: {}, L: {}, XL: {} })

    form = await openForm(page, seed.emptyId)
    for (const s of ["S", "M", "L", "XL"]) await form.getByRole("button", { name: `Remove ${s}`, exact: true }).click()
    await save(page)
    await saved(page)
    expect(await api.sizes(seed.emptyId)).toEqual({})
    await page.reload()
    await expect(page.getByRole("link", { name: "Add sizes" })).toBeVisible({ timeout: 60_000 })
    // The list view has the same way in.
    await page.getByRole("button", { name: "Show as a list" }).click()
    await expect(page.getByRole("link", { name: "Add sizes" })).toHaveAttribute("href", `/designs/${seed.emptyId}/sizes`)
  })

  test("a maker who was given the design reads the sizes and cannot change them", async ({ page }) => {
    await signIn(page, seed.maker)
    const api = await server(page, seed.maker)
    await page.goto(`${PARTNER_UI}/designs/${seed.olderId}`)
    await expect(page.getByText("Medium", { exact: true }).first()).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("link", { name: /(Edit|Add) sizes/ })).toHaveCount(0)
    await page.goto(`${PARTNER_UI}/designs/${seed.olderId}/sizes`)
    await expect(page).toHaveURL(new RegExp(`/designs/${seed.olderId}$`), { timeout: 60_000 })
    await expect(page.getByRole("button", { name: "Save sizes" })).toHaveCount(0)
    expect((await api.put(seed.olderId, [])).ok()).toBe(false)
    expect(Object.keys(await api.sizes(seed.olderId)).sort()).toEqual(["Medium", "XL"])
  })
})
