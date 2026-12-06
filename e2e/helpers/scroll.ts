import { expect, type Locator, type Page } from "@playwright/test"

/**
 * "Can a person reach the bottom of this panel?" — for drawers, modals and
 * side panels whose content can outgrow them.
 *
 * Checks what a user would notice, not a class name:
 *  1. the last item starts BELOW the panel's visible bottom (otherwise there is
 *     nothing to prove — the fixture is too small, and the test says so);
 *  2. after wheeling over the panel, the last item sits fully INSIDE the panel.
 *
 * The bug it was written for (2026-12-06): the Pending work board's notes
 * drawer used Medusa UI's `Drawer.Body`, which has no overflow rule. The list
 * ran off the bottom of the fixed-height drawer and the wheel did nothing.
 * Nothing errored; only a person scrolling noticed.
 */
export async function expectCanScrollToLastItem(
  page: Page,
  panel: Locator,
  lastItem: Locator,
  { maxWheels = 40 }: { maxWheels?: number } = {}
) {
  await expect(panel).toBeVisible()
  await expect(lastItem).toBeAttached()

  const panelBox = await panel.boundingBox()
  if (!panelBox) throw new Error("The panel has no box — is it rendered?")
  const panelBottom = panelBox.y + panelBox.height

  const before = await lastItem.boundingBox()
  if (!before) throw new Error("The last item has no box — is it rendered?")
  // 1. Guard the guard: a list that already fits proves nothing about scrolling.
  expect(
    before.y + before.height,
    "the last item already fits in the panel; add more rows so the test can fail"
  ).toBeGreaterThan(panelBottom)

  // 2. Wheel over the middle of the panel, like a person would, until the last
  //    item is fully inside the panel or we give up.
  await page.mouse.move(panelBox.x + panelBox.width / 2, panelBox.y + panelBox.height / 2)
  for (let i = 0; i < maxWheels; i++) {
    const box = await lastItem.boundingBox()
    if (box && box.y >= panelBox.y && box.y + box.height <= panelBottom + 1) break
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(50)
  }

  const after = await lastItem.boundingBox()
  expect(after, "the last item vanished while scrolling").not.toBeNull()
  expect(
    after!.y + after!.height,
    "could not scroll the last item into the panel — the panel does not scroll"
  ).toBeLessThanOrEqual(panelBottom + 1)
  expect(after!.y).toBeGreaterThanOrEqual(panelBox.y)
}
