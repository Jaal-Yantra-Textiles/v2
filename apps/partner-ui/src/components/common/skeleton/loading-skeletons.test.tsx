import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  AppShellSkeleton,
  CardGridSkeleton,
  FocusModalSkeleton,
  FormSkeleton,
  ListSkeleton,
  SectionSkeleton,
  SingleColumnPageSkeleton,
  TwoColumnPageSkeleton,
} from "."

describe("loading skeletons", () => {
  it.each([
    ["list", <ListSkeleton />],
    ["list with pictures", <ListSkeleton thumbnail />],
    ["section", <SectionSkeleton />],
    ["form", <FormSkeleton />],
    ["cards", <CardGridSkeleton />],
    ["modal", <FocusModalSkeleton />],
    ["modal table", <FocusModalSkeleton body="table" />],
    ["app", <AppShellSkeleton />],
    ["one column", <SingleColumnPageSkeleton />],
    ["two columns", <TwoColumnPageSkeleton />],
  ])("%s says it is loading exactly once, to screen readers only", (_name, el) => {
    const html = renderToStaticMarkup(el)
    expect(html.match(/aria-busy="true"/g)?.length).toBe(1)
    expect(html.match(/class="sr-only"/g)?.length).toBe(1)
    expect(html).toContain('role="status"')
    expect(html).toContain("animate-pulse")
    // The page's own colour: a shape painted in it cannot be seen.
    expect(html).not.toMatch(/bg-ui-bg-component(?!-)/)
  })
})
