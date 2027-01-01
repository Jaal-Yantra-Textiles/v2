import { APIRequestContext, expect, Page, request as playwrightRequest, test } from "@playwright/test"
import * as fs from "fs"
import * as path from "path"

import { FAKE_INDIA_POST_KEY, startFakeIndiaPostPrice } from "../helpers/fake-india-post-price"
import { Api, Login, PARTNER_UI, signInToPortal, signedIn, until } from "../helpers/signed-in"

/**
 * A producer asks a tailor for a sample before the full order, in the portal,
 * against the real server (#3204, #3209, #3213, #3215).
 *
 *   1. The ask: the request form shows the tailor's price for a SHIRT (560),
 *      not their jacket price (3,900), and sends a sample with the full order's
 *      size behind it.
 *   2. The price: every line of the sample's cost on screen is the number the
 *      server gives; the courier line is read before the price can be accepted.
 *   3. The sample is made and checked; the producer approves it, and the full
 *      order appears at the price the tailor gave with the sample.
 *
 * Invented names and figures. Money is never taken: staff waive the bill, the
 * way they do for a producer on account.
 *
 * JYT's paid inspection (#3214) is the `@inspection` test: the producer switches
 * it on while asking, sees what it costs before accepting, and the bill carries
 * that amount. It runs in the second step too, which names JYT's warehouse.
 *
 * The courier line is checked both ways. The main e2e step runs with the
 * producer-pays switch off; a second step runs the `@courier` test with
 * PRODUCER_PAYS_COURIER=true and a stand-in for India Post's price.
 *
 * @partnerui — needs the partner UI on :5173 and the seed (`pnpm e2e:seed`).
 */

const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-seed.json")
const COURIER_ON = process.env.PRODUCER_PAYS_COURIER === "true"
/** Where the backend of the courier step looks for India Post (see e2e.yml). */
const FAKE_POST_PORT = Number(new URL(process.env.INDIA_POST_API_URL || "http://127.0.0.1:9911").port)
const FAKE_POST_PRICE = 178
/** JYT's warehouse for inspections, as the backend of the second step was told (see e2e.yml). */
const INSPECTION_PLACE = process.env.JYT_INSPECTION_LOCATION_ID || ""
/** The digits of an amount on screen, whatever the currency sign. */
const amountIn = (text: string) => Number(text.replace(/[^0-9.]/g, ""))

const SAMPLE_PRICE = 400
const FULL_PRICE = 350
const FULL_PIECES = 60
const METRES_A_PIECE = 2

type World = {
  admin: Api; studio: Api; tailor: Api; producer: Login; maker: Login; shirtRate: number; jacketRate: number
  cloth: string; clothName: string; jytShelf: string; jytShelfCity: string
}

/** The people, a cloth on JYT's shelf, all through the routes staff and partners use. */
const world = async (request: APIRequestContext): Promise<World> => {
  if (!fs.existsSync(SEED_FILE)) throw new Error(`No seed at ${SEED_FILE}: run "pnpm e2e:seed" first`)
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf-8"))
  if (!seed.sampleJourney) throw new Error("The seed has no sampleJourney: run it again")
  const { producer, maker, shirtRate, jacketRate, jytShelf, jytShelfCity } = seed.sampleJourney
  const admin = await signedIn(request, "user", seed)
  const studio = await signedIn(request, "partner", producer)
  const tailor = await signedIn(request, "partner", maker)

  const u = Date.now()
  const clothName = `Test twill ${u}`
  const cloth = (await admin.post("/admin/inventory-items", { title: clothName, sku: `e2e-twill-${u}` })).inventory_item.id as string
  await admin.post(`/admin/inventory-items/${cloth}/rawmaterials`, {
    rawMaterialData: { name: clothName, composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: 600, cost_currency: "inr" },
  })
  await admin.post(`/admin/inventory-items/${cloth}/location-levels`, { location_id: jytShelf, stocked_quantity: 40 })
  return { admin, studio, tailor, producer, maker, shirtRate, jacketRate, cloth, clothName, jytShelf, jytShelfCity }
}

const newDesign = async (w: World, name: string) => {
  const id = (
    await w.studio.post("/partners/designs", {
      name, description: "A plain shirt", design_type: "Original", priority: "High", product_type: "Shirt",
      size_sets: [{ size_label: "M", measurements: { chest: 96 } }],
    })
  ).design.id as string
  await w.studio.post(`/partners/designs/${id}/inventory`, { inventoryItems: [{ inventoryId: w.cloth, plannedQuantity: METRES_A_PIECE }] })
  return id
}

const requests = async (w: World, designId: string) =>
  (await w.studio.get(`/partners/designs/${designId}/estimate-requests`)).estimate_requests as any[]

/** Money as this browser writes it, so a number from the server can be looked for on the page. */
const rupees = (page: Page, amount: number) =>
  page.evaluate((v) => new Intl.NumberFormat(undefined, { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(v), amount)
/** The design board's own short form. */
const short = (amount: number) => `₹${amount.toLocaleString("en-IN")}`

const openDesign = async (page: Page, designId: string) => {
  await page.goto(`${PARTNER_UI}/designs/${designId}`)
  await expect(page.getByTestId("design-board")).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId("design-board-loading")).toHaveCount(0, { timeout: 60_000 })
}

/** Hold one kind of answer back, so what the page shows meanwhile can be looked at. Returns how to let it through. */
const holdBack = async (page: Page, match: RegExp) => {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route(match, async (route) => {
    if (route.request().method() === "GET") await gate
    // The page may have moved on while this waited.
    await route.continue().catch(() => undefined)
  })
  return async () => release()
}

const noErrorScreen = async (page: Page) => {
  await expect(page.getByText(/something went wrong|unexpected error|an error occurred/i)).toHaveCount(0)
}

test.describe("A sample before the full order, real server @partnerui", () => {
  test.describe.configure({ mode: "serial" })
  test.setTimeout(240_000)

  let w: World
  let designId: string
  let sampleId: string
  let responseId: string

  // Its own connection: the tests go on using it, and Playwright's `request` of a beforeAll ends with the hook.
  let http: APIRequestContext
  test.beforeAll(async () => {
    http = await playwrightRequest.newContext()
    w = await world(http)
    designId = await newDesign(w, "Riverbend shirt")
  })
  test.afterAll(async () => {
    await http?.dispose()
  })

  test("the ask: the tailor's shirt price is shown, and a sample for 60 is sent", async ({ page }) => {
    // What the server says about this tailor, for a shirt and for any product.
    const makers = async (query: string) => {
      const { makers } = await w.studio.get(`/partners/makers?technique=stitching&quantity=1${query}`)
      return (makers as any[]).find((m) => m.partner.id === w.maker.id)?.rates.map((r: any) => r.price_low).sort((a: number, b: number) => a - b)
    }
    expect(await makers("")).toEqual([w.shirtRate, w.jacketRate])
    expect(await makers("&product_type=Shirt")).toEqual([w.shirtRate])

    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.producer)

    // The form opens with skeletons while the design's materials are read, never an error.
    const release = await holdBack(page, new RegExp(`/partners/designs/${designId}/inventory`))
    await page.goto(`${PARTNER_UI}/designs/${designId}/estimate-request`)
    const form = page.getByRole("dialog")
    await expect(form.locator(".animate-pulse").first()).toBeVisible({ timeout: 60_000 })
    await expect(form.getByText("What do you need made?")).toHaveCount(0)
    await noErrorScreen(page)
    await release()

    await expect(form.getByText("What do you need made?")).toBeVisible({ timeout: 60_000 })
    await form.getByText("A sample first", { exact: true }).click()
    await form.locator("#order-pieces").fill("1")
    await form.locator("#order-full").fill(String(FULL_PIECES))
    // The design's own cloth, from JYT, with the metres for the sample and for all of it.
    await expect(form.getByRole("checkbox", { name: w.clothName })).toBeChecked()
    await expect(form).toContainText(`${METRES_A_PIECE} m needed now.`)
    await expect(form).toContainText(`${METRES_A_PIECE * FULL_PIECES} m for the full ${FULL_PIECES}.`)
    await expect(form.getByRole("combobox", { name: "Where it comes from" }).first()).toContainText("From JYT")

    await form.getByRole("button", { name: "Next", exact: true }).click()
    await form.getByRole("combobox").filter({ hasText: "Choose the work" }).click()
    await page.getByRole("option", { name: "Stitching", exact: true }).click()

    // #3213: the price beside the tailor is the one for a shirt.
    const card = form.locator("label").filter({ hasText: w.maker.name })
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card).toContainText(`INR ${w.shirtRate.toLocaleString()} per piece`)
    await expect(card).not.toContainText(w.jacketRate.toLocaleString())
    await card.getByRole("checkbox").click()
    await expect(card).toContainText("Asking")

    await form.getByRole("button", { name: "Check and send", exact: true }).click()
    await expect(form).toContainText(`A sample of 1 first, then ${FULL_PIECES} if you approve it.`)
    const sent = page.waitForResponse((r) => r.url().includes("/estimate-request-batch") && r.request().method() === "POST")
    await form.getByRole("button", { name: "Send to 1 maker", exact: true }).click()
    // No photo on the design: the form says so and asks once more.
    await page.getByRole("button", { name: "Send anyway", exact: true }).click()
    expect((await sent).status()).toBeLessThan(300)

    // Back on the design, the stage waits for the tailor.
    await expect(page.getByTestId("design-board")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId("design-board")).toContainText(`Sample, then ${FULL_PIECES} pieces`, { timeout: 30_000 })
    await expect(page.getByTestId("design-board")).toContainText("Waiting for prices")

    // What reached the server is what was filled in.
    const [asked] = await requests(w, designId)
    expect(asked).toMatchObject({ purpose: "sample", full_quantity: FULL_PIECES, facets: { technique: "stitching", quantity: 1 } })
    expect(asked.facets.materials).toEqual([
      expect.objectContaining({ inventory_item_id: w.cloth, name: w.clothName, metres_per_piece: METRES_A_PIECE, source: "jyt" }),
    ])
    expect(asked.estimates).toHaveLength(1)
    expect(asked.estimates[0]).toMatchObject({ maker: { id: w.maker.id }, state: "awaiting" })
    // #3213 again: the price the tailor's own form opens with is the shirt's.
    expect(asked.estimates[0].from_rate_card?.unit_price).toBe(w.shirtRate)
    sampleId = asked.id
    responseId = asked.estimates[0].response_id
  })

  test("the tailor's form opens at their shirt price, and what it says they receive is what the server pays", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.maker)
    await page.goto(`${PARTNER_UI}/inquiries/${sampleId}`)
    const form = page.getByRole("dialog")
    await expect(form).toContainText(`1 as a sample, then ${FULL_PIECES}`, { timeout: 60_000 })
    // #3213: opened with the price for a shirt, never the jacket's.
    await expect(form).toContainText(`Filled in from your rate card (${await rupees(page, w.shirtRate)} per piece`)
    const field = (label: string, nth: number) =>
      form.locator(`xpath=.//label[normalize-space()="${label}"]/following-sibling::div//input`).nth(nth)
    await expect(field("Price per piece", 0)).toHaveValue(String(w.shirtRate))

    // Their price for the sample, then for the full order.
    await field("Price per piece", 0).fill(String(SAMPLE_PRICE))
    await field("Days to make", 0).fill("6")
    await field("Price per piece", 1).fill(String(FULL_PRICE))
    await field("Days to make", 1).fill("30")
    const receive = form.getByTestId("you-receive")
    await expect(receive).toContainText(await rupees(page, SAMPLE_PRICE))
    await expect(form).toContainText(`${await rupees(page, FULL_PRICE * FULL_PIECES)} for ${FULL_PIECES} pieces.`)
    const promised = (await receive.innerText()).replace(/\s+/g, " ")

    const sent = page.waitForResponse((r) => r.url().endsWith(`/partners/inquiries/${sampleId}/submit`) && r.request().method() === "POST")
    await form.getByRole("button", { name: "Send estimate", exact: true }).click()
    const answer = await sent
    expect(answer.status(), await answer.text()).toBe(200)
    await expect(page.getByText("Estimate sent. It holds for 14 days.")).toBeVisible()

    // The producer's side of the same answer: the prices typed, and the tailor's share as the form promised it.
    const [priced] = await requests(w, designId)
    const e = priced.estimates[0]
    expect(e).toMatchObject({ state: "firm", unit_price: SAMPLE_PRICE, lead_time_days: 6, full_order: { unit_price: FULL_PRICE, quantity: FULL_PIECES } })
    expect(e.sample_price.job.maker_amount).toBeGreaterThan(SAMPLE_PRICE)
    expect(promised).toContain(`You receive ${await rupees(page, e.sample_price.job.maker_amount)}`)
  })

  test("the price: every line is the server's, the courier is read first, then it is accepted", async ({ page }) => {
    const [priced] = await requests(w, designId)
    const e = priced.estimates[0]
    const p = e.sample_price
    // The fixture must be worth reading: a priced fabric line, a job, and a total above the stitching alone.
    expect(e).toMatchObject({ state: "firm", unit_price: SAMPLE_PRICE, full_order: { unit_price: FULL_PRICE, quantity: FULL_PIECES, total: FULL_PRICE * FULL_PIECES, holds: true } })
    expect(p.fabric).toHaveLength(1)
    expect(p.job.making_amount).toBe(SAMPLE_PRICE)
    expect(p.total).toBeGreaterThan(SAMPLE_PRICE + p.fabric[0].cost)
    const { courier } = await w.studio.get(`/partners/designs/${designId}/estimate-requests/${sampleId}/courier-estimate?response_id=${responseId}`)
    expect(courier.who_pays).toBe(COURIER_ON ? "producer" : "not_charged")

    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.producer)

    // The design page draws its skeletons while the plan is read, then the activities (#3207), never an error.
    const releasePlan = await holdBack(page, new RegExp(`/partners/designs/${designId}/plan`))
    await page.goto(`${PARTNER_UI}/designs/${designId}`)
    await expect(page.getByTestId("design-board-loading")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId("design-board-loading").locator(".animate-pulse").first()).toBeVisible()
    await expect(page.getByTestId("design-activities")).toHaveCount(0)
    await noErrorScreen(page)
    await releasePlan()
    await expect(page.getByTestId("design-board-loading")).toHaveCount(0, { timeout: 60_000 })
    await expect(page.getByTestId("design-activities")).toBeVisible()

    // The tailor's price on the board.
    const quote = page.getByTestId(`quote-${responseId}`)
    await expect(quote).toContainText(w.maker.name)
    await expect(quote).toContainText(short(SAMPLE_PRICE))
    await expect(quote).toContainText(
      `Then ${FULL_PIECES} pieces: ${await rupees(page, FULL_PRICE * FULL_PIECES)} (${await rupees(page, FULL_PRICE)} each).`
    )
    await expect(quote).toContainText(`Sample total ${await rupees(page, p.total)}, before courier.`)

    // Accept opens with skeletons while the courier terms are read, and cannot be pressed before they are on screen.
    const release = await holdBack(page, /\/courier-estimate/)
    await quote.getByRole("button", { name: "Accept this price", exact: true }).click()
    const modal = page.getByRole("dialog").filter({ hasText: `Accept ${w.maker.name}'s estimate?` })
    await expect(modal).toBeVisible()
    await expect(modal.locator(".animate-pulse").first()).toBeVisible()
    await expect(modal.getByTestId("courier-terms")).toHaveCount(0)
    await expect(modal.getByRole("button", { name: "Accept", exact: true })).toBeDisabled()
    await noErrorScreen(page)
    await release()

    // The courier line, in the server's own words.
    const terms = modal.getByTestId("courier-terms")
    await expect(terms).toBeVisible({ timeout: 30_000 })
    await expect(terms).toContainText(courier.text)
    if (!COURIER_ON) await expect(terms).toContainText("JYT does not bill you for the courier.")

    // Each line of the sample's price.
    const f = p.fabric[0]
    const line = (label: string | RegExp) => modal.locator("div.flex.items-start.justify-between").filter({ hasText: label })
    await expect(line(`${w.clothName}, ${f.metres_billed} m × ${await rupees(page, f.price_per_metre)}`)).toContainText(await rupees(page, f.cost))
    await expect(line(/^Stitching/)).toContainText(await rupees(page, p.job.making_amount))
    await expect(line(`Sample extra for the maker, ${p.rule.maker_bps / 100}%`)).toContainText(await rupees(page, p.job.maker_extra_amount))
    await expect(line(/^Sample total/)).toContainText(await rupees(page, p.total))
    await expect(modal).toContainText("Courier is not in this total.")

    // Paying all of it now: the button says what the bill will be.
    await modal.getByText("Pay everything now", { exact: true }).click()
    const confirm = modal.getByRole("button", { name: /^Accept and pay / })
    await expect(confirm).toHaveText(`Accept and pay ${await rupees(page, p.total)}`)
    const accepted = page.waitForResponse((r) => /\/estimate-requests\/[^/]+\/accept$/.test(new URL(r.url()).pathname) && r.request().method() === "POST")
    await confirm.click()
    const answer = await accepted
    expect(answer.status(), await answer.text()).toBe(201)
    const sentBody = answer.request().postDataJSON()
    // Only a producer who was shown that the courier is theirs is ever billed for it.
    expect(sentBody.courier_terms_shown ?? false).toBe(COURIER_ON)
    expect((await answer.json()).bill.total).toBe(p.total)

    // The stage now says what is owed and that the tailor waits for the money.
    await expect(modal).toHaveCount(0, { timeout: 30_000 })
    const board = page.getByTestId("design-board")
    await expect(board).toContainText(`Paid ${short(0)} of ${short(p.total)}.`, { timeout: 30_000 })
    await expect(board).toContainText("The maker gets the job once your payment is confirmed.")
    const [now] = await requests(w, designId)
    expect(now.estimates[0]).toMatchObject({ state: "accepted", bill: { total: p.total, paid: 0, job_status: "awaiting_payment" } })
  })

  test("the sample is made and checked; approving it brings the full order at the price given", async ({ page }) => {
    // Everything between paying and deciding, as each person does it.
    const [taken] = await requests(w, designId)
    const bill = taken.estimates[0].bill
    await w.admin.post(`/admin/purchase-bills/${bill.id}/waive`, { reason: "e2e: no payment provider in tests", whole: true })
    // JYT's cloth for the sample reaches the tailor, who counts it in; only then is the job theirs.
    const cloth = await until(
      async () => ((await w.tailor.get("/partners/incoming-materials")).incoming_materials as any[]).find((m) => m.design?.id === designId),
      (m) => !!m,
      "the cloth is on its way to the tailor"
    )
    await w.tailor.post(`/partners/incoming-materials/${cloth.id}/receive`, { counted: cloth.quantity, photos: ["https://example.com/count.jpg"] })
    const withJob = await until(() => requests(w, designId), (rs) => !!rs[0].estimates[0].job?.maker_run_id, "the tailor gets the job")
    const runId = withJob[0].estimates[0].job.maker_run_id as string
    for (const step of ["accept", "start", "finish"]) await w.tailor.post(`/partners/production-runs/${runId}/${step}`)
    await w.tailor.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 1 })
    await w.studio.post(`/partners/production-runs/${runId}/count-in`)
    await until(() => requests(w, designId), (rs) => !!rs[0].estimates[0].bill?.quality_check_task_id, "the sample can be checked")
    await w.studio.post(`/partners/estimate-jobs/${bill.job_id}/quality-check`, { result: "passed" })
    await until(() => requests(w, designId), (rs) => rs[0].sample?.can_decide === true, "the sample can be approved")

    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.producer)
    await openDesign(page, designId)
    const board = page.getByTestId("design-board")
    await expect(board).toContainText("Is the sample right?")
    await expect(board).toContainText(`Go on with the full ${FULL_PIECES} pieces, or stop here.`)

    await board.getByRole("button", { name: "Approve the sample", exact: true }).click()
    const ask = page.getByRole("alertdialog")
    await expect(ask).toContainText("Approve this sample?")
    await expect(ask).toContainText(`The same maker is asked for the full ${FULL_PIECES} pieces at the price they gave.`)
    const decided = page.waitForResponse((r) => r.url().endsWith("/sample-decision") && r.request().method() === "POST")
    await ask.getByRole("button", { name: "Approve the sample", exact: true }).click()
    const answer = await decided
    expect(answer.status(), await answer.text()).toBe(201)

    // The board moves on to the full order at once: the sample's own stage is no longer on it.
    await expect(page.getByText("Sample approved. The full order is ready for you to accept.")).toBeVisible()
    await expect(board.getByRole("button", { name: "Approve the sample" })).toHaveCount(0, { timeout: 30_000 })
    await expect(board).not.toContainText("Is the sample right?")
    await expect(board).toContainText("1 price is in. Choose your maker")

    // The full order: a new request to the same tailor, already at their price, and it still holds.
    const all = await requests(w, designId)
    const full = all.find((r) => r.sample_of_request_id === sampleId)
    expect(full, "a full-order request made from the sample").toBeTruthy()
    expect(full).toMatchObject({ purpose: "production", facets: { quantity: FULL_PIECES } })
    const fe = full.estimates[0]
    expect(fe).toMatchObject({ maker: { id: w.maker.id }, state: "firm", unit_price: FULL_PRICE, total: FULL_PRICE * FULL_PIECES, quantity: FULL_PIECES })
    expect(new Date(fe.firm_until).getTime()).toBeGreaterThan(Date.now())

    const quote = page.getByTestId(`quote-${fe.response_id}`)
    await expect(quote).toBeVisible({ timeout: 30_000 })
    await expect(quote).toContainText(w.maker.name)
    await expect(quote).toContainText(short(FULL_PRICE))
    await expect(quote).toContainText(`${short(FULL_PRICE * FULL_PIECES)} for ${FULL_PIECES} pieces`)
    await expect(quote.getByRole("button", { name: "Accept this price", exact: true })).toBeEnabled()
    await quote.getByRole("button", { name: "Read the full price", exact: true }).click()
    const drawer = page.getByRole("dialog")
    await expect(drawer).toContainText("Price holds until")
    await expect(drawer).toContainText(await rupees(page, FULL_PRICE))
    await page.keyboard.press("Escape")

    // The list keeps the sample's own stage, with what was decided and the cloth for the rest.
    await board.getByRole("button", { name: "Show as a list", exact: true }).click()
    await expect(page.getByText(`You approved the sample. The full order of ${FULL_PIECES} is in the plan.`)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("link", { name: `Take JYT fabric for the ${FULL_PIECES}` })).toHaveAttribute(
      "href",
      new RegExp(`/designs/${designId}/add-inventory\\?item=${w.cloth}&pieces=${FULL_PIECES}$`)
    )
  })
})

test.describe("The producer pays the courier, real server @partnerui @courier", () => {
  test.setTimeout(240_000)
  test.skip(!COURIER_ON, "Runs in the e2e step that starts the backend with PRODUCER_PAYS_COURIER=true")

  let post: Awaited<ReturnType<typeof startFakeIndiaPostPrice>>
  test.beforeAll(async () => {
    expect(process.env.INDIA_POST_API_KEY, "the backend must be given the stand-in's key").toBe(FAKE_INDIA_POST_KEY)
    post = await startFakeIndiaPostPrice(FAKE_POST_PORT, FAKE_POST_PRICE)
  })
  test.afterAll(async () => {
    await post?.stop()
  })

  test("the courier's cost is on the screen before the price can be accepted, and accepting says it was read", async ({ page, request }) => {
    const w = await world(request)
    const designId = await newDesign(w, "Riverbend courier shirt")
    const { estimate_request: asked } = await w.studio.post(`/partners/designs/${designId}/estimate-requests`, {
      maker_ids: [w.maker.id], facets: { technique: "stitching", quantity: 6 },
    })
    const responseId = asked.estimates[0].response_id as string
    const url = `/partners/designs/${designId}/estimate-requests/${asked.id}/courier-estimate?response_id=${responseId}`

    // Before the tailor says how big the parcel is, the cost is not known, and the page says so.
    await w.tailor.post(`/partners/inquiries/${asked.id}/submit`, { verdict: "can_make", unit_price: 800 })
    expect((await w.studio.get(url)).courier).toMatchObject({ who_pays: "producer", amount: null })
    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.producer)
    await openDesign(page, designId)
    const quote = page.getByTestId(`quote-${responseId}`)
    await quote.getByRole("button", { name: "Accept this price", exact: true }).click()
    const modal = page.getByRole("dialog").filter({ hasText: `Accept ${w.maker.name}'s estimate?` })
    const terms = modal.getByTestId("courier-terms")
    await expect(terms).toContainText("The courier cost is added at actual cost. It is not known yet.", { timeout: 30_000 })
    await modal.getByRole("button", { name: "Cancel", exact: true }).click()

    // The tailor gives the packed parcel: now India Post's price for it is shown.
    await w.tailor.post(`/partners/inquiries/${asked.id}/submit`, {
      verdict: "can_make", unit_price: 800, parcel: { weight_grams: 1500, length: 30, breadth: 20, height: 10 },
    })
    const { courier } = await w.studio.get(url)
    expect(courier).toMatchObject({ who_pays: "producer", amount: FAKE_POST_PRICE })
    expect(post.calls.some((c) => c.includes("tariff"))).toBe(true)
    await page.reload()
    await expect(page.getByTestId("design-board-loading")).toHaveCount(0, { timeout: 60_000 })
    await quote.getByRole("button", { name: "Accept this price", exact: true }).click()
    await expect(terms).toContainText(`Courier about ₹${FAKE_POST_PRICE}. You pay what it really costs, with no JYT fee.`, { timeout: 30_000 })
    await expect(terms).toContainText(courier.text)
    await expect(terms).toContainText("If the maker uses their own courier, you settle that cost between you.")
    // An estimate is never in what is paid now.
    await modal.getByText("Pay everything now", { exact: true }).click()
    const confirm = modal.getByRole("button", { name: /^Accept and pay / })
    await expect(confirm).toHaveText(`Accept and pay ${await rupees(page, 800 * 6)}`)

    const accepted = page.waitForResponse((r) => /\/estimate-requests\/[^/]+\/accept$/.test(new URL(r.url()).pathname) && r.request().method() === "POST")
    await confirm.click()
    const answer = await accepted
    expect(answer.status(), await answer.text()).toBe(201)
    expect(answer.request().postDataJSON().courier_terms_shown).toBe(true)
    expect((await answer.json()).bill.total).toBe(800 * 6)
  })
})

test.describe("JYT inspects the pieces, real server @partnerui @inspection", () => {
  test.skip(!INSPECTION_PLACE, "Runs in the e2e step that starts the backend with JYT_INSPECTION_LOCATION_ID")
  test.setTimeout(240_000)

  const PIECES = 6
  const PRICE = 800

  // With the producer paying the courier, the accept window waits for India Post's price.
  let post: Awaited<ReturnType<typeof startFakeIndiaPostPrice>> | undefined
  test.beforeAll(async () => {
    if (COURIER_ON) post = await startFakeIndiaPostPrice(FAKE_POST_PORT, FAKE_POST_PRICE)
  })
  test.afterAll(async () => {
    await post?.stop()
  })

  test("the producer switches it on while asking, sees the amount before accepting, and the bill carries it", async ({ page, request }) => {
    const w = await world(request)
    expect(INSPECTION_PLACE, "the backend must be told the seeded JYT shelf").toBe(w.jytShelf)
    const designId = await newDesign(w, "Riverbend inspected shirt")
    await page.setViewportSize({ width: 1280, height: 1000 })
    await signInToPortal(page, w.producer)

    // The ask, up to the last step.
    await page.goto(`${PARTNER_UI}/designs/${designId}/estimate-request`)
    const form = page.getByRole("dialog")
    await expect(form.getByText("What do you need made?")).toBeVisible({ timeout: 60_000 })
    await form.locator("#order-pieces").fill(String(PIECES))
    await form.getByRole("button", { name: "Next", exact: true }).click()
    await form.getByRole("combobox").filter({ hasText: "Choose the work" }).click()
    await page.getByRole("option", { name: "Stitching", exact: true }).click()
    const card = form.locator("label").filter({ hasText: w.maker.name })
    await card.getByRole("checkbox").click()
    await expect(card).toContainText("Asking")
    const priced = page.waitForResponse((r) => r.url().includes(`/partners/designs/${designId}/inspection-price`) && r.ok())
    await form.getByRole("button", { name: "Check and send", exact: true }).click()

    // Off unless they choose it, with what it would cost beside the switch: the server's own figure.
    const draft = (await (await priced).json()).inspection
    expect(draft).toMatchObject({ available: true, sent_to: { city: w.jytShelfCity } })
    const about = draft.quotes.find((q: any) => q.maker_id === w.maker.id).price.amount as number
    expect(about).toBeGreaterThanOrEqual(draft.rule.least_fee)
    const ask = form.getByTestId("jyt-inspection")
    await expect(ask).toBeVisible({ timeout: 30_000 })
    await expect(ask.getByRole("switch")).not.toBeChecked()
    await expect(ask).toContainText(`With ${w.maker.name}: about ${await rupees(page, about)} with GST.`)
    await expect(ask).toContainText(`At least ${await rupees(page, draft.rule.least_fee)}.`)
    await expect(ask).toContainText("You see the exact amount before you accept a price.")
    await expect(ask.getByTestId("inspection-address")).toHaveCount(0)
    await ask.getByRole("switch").click()
    await expect(ask.getByTestId("inspection-address")).toContainText(`The maker's parcel goes to JYT in ${w.jytShelfCity}.`)

    const sent = page.waitForResponse((r) => r.url().includes("/estimate-request-batch") && r.request().method() === "POST")
    await form.getByRole("button", { name: "Send to 1 maker", exact: true }).click()
    await page.getByRole("button", { name: "Send anyway", exact: true }).click()
    expect((await sent).status()).toBeLessThan(300)
    const board = page.getByTestId("design-board")
    await expect(board).toBeVisible({ timeout: 60_000 })
    const [asked] = await requests(w, designId)
    expect(asked).toMatchObject({ purpose: "production", jyt_inspection: true, facets: { quantity: PIECES } })
    const responseId = asked.estimates[0].response_id as string

    // The tailor's price is in: now the amount is exact.
    await w.tailor.post(`/partners/inquiries/${asked.id}/submit`, {
      verdict: "can_make", unit_price: PRICE, parcel: { weight_grams: 1500, length: 30, breadth: 20, height: 10 },
    })
    const at = `/partners/designs/${designId}/estimate-requests/${asked.id}/inspection`
    const { inspection } = await w.studio.get(at)
    expect(inspection).toMatchObject({ wanted: true, can_change: true })
    const price = inspection.quotes.find((q: any) => q.response_id === responseId).price
    expect(price.amount).toBeCloseTo(price.fee + price.gst + (price.rounding ?? 0), 2)

    await page.reload()
    await expect(page.getByTestId("design-board-loading")).toHaveCount(0, { timeout: 60_000 })
    // The list of requests marks this one.
    await board.getByRole("button", { name: "Show as a list", exact: true }).click()
    await expect(page.getByText("JYT inspects", { exact: true })).toBeVisible({ timeout: 30_000 })
    await page.getByRole("button", { name: "Show as a board", exact: true }).click()
    const quote = page.getByTestId(`quote-${responseId}`)
    await quote.getByRole("button", { name: "Accept this price", exact: true }).click()
    const modal = page.getByRole("dialog").filter({ hasText: `Accept ${w.maker.name}'s estimate?` })
    const choice = modal.getByTestId("jyt-inspection")
    await expect(choice.getByRole("switch")).toBeChecked({ timeout: 30_000 })
    await expect(choice.getByTestId("inspection-price")).toHaveText(`${await rupees(page, price.amount)} with GST, on the same bill.`)
    await expect(choice.getByTestId("inspection-address")).toContainText(w.jytShelfCity)
    const line = modal.locator("div.grid.grid-cols-2").filter({ hasText: /^JYT inspection/ })
    await expect(line).toContainText(await rupees(page, price.amount))

    // What is paid: with it, without it, and with it again.
    await modal.getByText("Pay everything now", { exact: true }).click()
    const confirm = modal.getByRole("button", { name: /^Accept and pay / })
    await expect(confirm).toBeEnabled({ timeout: 30_000 })
    const withIt = amountIn(await confirm.innerText())
    const flip = () => page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/inspection") && r.request().method() === "POST")
    let flipped = flip()
    await choice.getByRole("switch").click()
    expect((await flipped).status()).toBeLessThan(300)
    await expect(line).toHaveCount(0)
    await expect(confirm).toBeEnabled({ timeout: 30_000 })
    const without = amountIn(await confirm.innerText())
    expect(withIt - without).toBeCloseTo(price.amount, 2)
    expect(without).toBeGreaterThanOrEqual(PRICE * PIECES)
    expect((await w.studio.get(at)).inspection.wanted).toBe(false)
    flipped = flip()
    await choice.getByRole("switch").click()
    expect((await flipped).status()).toBeLessThan(300)
    await expect(line).toContainText(await rupees(page, price.amount))
    await expect(confirm).toBeEnabled({ timeout: 30_000 })
    await expect(confirm).toHaveText(`Accept and pay ${await rupees(page, withIt)}`)

    const accepted = page.waitForResponse((r) => /\/estimate-requests\/[^/]+\/accept$/.test(new URL(r.url()).pathname) && r.request().method() === "POST")
    await confirm.click()
    const answer = await accepted
    expect(answer.status(), await answer.text()).toBe(201)
    expect(answer.request().postDataJSON().expected_inspection_amount).toBe(price.amount)
    expect((await answer.json()).bill.total).toBe(withIt)

    // On the bill, and no longer theirs to change.
    const [now] = await requests(w, designId)
    expect(now.estimates[0]).toMatchObject({ state: "accepted", bill: { total: withIt, inspection: { price: { amount: price.amount } } } })
    expect((await w.studio.get(at)).inspection).toMatchObject({ wanted: true, can_change: false })
  })
})
