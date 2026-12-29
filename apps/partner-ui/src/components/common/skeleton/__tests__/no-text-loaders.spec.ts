import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * First loads show a skeleton (`components/common/skeleton`), never "Loading…"
 * text, a bare spinner or a blank. The lists below are the places that are
 * something else on purpose: add to one only with a reason.
 */
const SRC = join(__dirname, "../../../..")

/** Spinners that report work in progress, not a page waiting for its data. */
const SPINNERS: Record<string, string> = {
  "components/search/search.tsx": "results refreshing inside the search box",
  "components/common/file-preview/file-preview.tsx": "a file being uploaded or exported",
  "routes/home/home.tsx": "the icon of the shuffle button",
  "routes/categories/category-organize/components/organize-category-form/organize-category-form.tsx":
    "the new order being saved",
  "routes/workflow-executions/workflow-execution-detail/components/workflow-execution-history-section/workflow-execution-history-section.tsx":
    "a step that is really running",
}

/** Sections most partners never see: a skeleton that then vanishes would make the page jump. */
const BLANK_UNTIL_KNOWN: Record<string, string> = {
  "components/work-orders/run-quality-section.tsx": "only finished jobs with something to check or redo",
  "components/work-orders/run-stage-panel.tsx": "only runs that are one stage of several",
  "routes/settings/plan/components/monthly-bills.tsx": "only partners with a bill or an offer",
  "routes/settings/stores/stores.tsx": "only a live storefront has a domain section",
  "routes/products/product-detail/components/product-dropship-section/product-dropship-section.tsx":
    "only producers and drop-shipped products",
  "routes/products/product-detail/components/product-maker-item-section/product-maker-item-section.tsx":
    "only shops on their own server",
  "routes/designs/design-detail/components/design-jyt-materials-section.tsx": "only designs with JYT material",
  "routes/orders/purchase-create/jyt-materials-section.tsx": "only when JYT has material to offer",
  "routes/orders/order-list/components/incoming-jyt-materials/incoming-jyt-materials.tsx":
    "only when JYT fabric is on its way",
  "routes/orders/order-detail/components/order-balance-section/order-balance-section.tsx":
    "only orders paid in parts",
  "routes/products/product-image-variants-edit/product-image-variants-edit.tsx": "a redirect guard",
  "routes/products/product-create/components/product-create-details-form/components/product-create-details-variant-section/shared-options.tsx":
    "only shops with shared options",
}

const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/[^\n]*/g, "$1")

export const loaderProblems = (file: string, source: string): string[] => {
  const s = strip(source)
  const out: string[] = []
  // "Loading…", 'Loading designs...', >Loading the brief…<
  if (/\bLoading\b[^<>"'`{}\n]*(…|\.\.\.)/.test(s) || /(>|["'`])\s*Loading\s*(<|["'`])/.test(s)) {
    out.push("loading text")
  }
  // t("labels.loading"), t("x.y.loadingDesign")
  if (/\bt\(\s*["'`][\w.]*\bloading\w*["'`]/.test(s)) out.push("translated loading text")
  if (/<Spinner\b|<Loader\b|\banimate-spin\b/.test(s) && !(file in SPINNERS)) out.push("spinner")
  if (
    /(isPending|isLoading)[^?\n]{0,40}\?\s*(null|undefined|<><\/>)\s*:/.test(s) ||
    (/if \([^)]*\b(isPending|isLoading)\b[^)]*\)\s*\{?\s*return null\b/.test(s) && !(file in BLANK_UNTIL_KNOWN)) ||
    // A modal that draws its form when ready and nothing before that.
    (/\{\s*(ready|isReady)\s*&&/.test(s) && !/Skeleton\b/.test(s))
  ) {
    out.push("blank while loading")
  }
  return out
}

const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => relative(SRC, join(SRC, f)))
  .filter(
    (f) =>
      f.endsWith(".tsx") &&
      !f.includes("__tests__") &&
      !/\.(test|spec)\.tsx$/.test(f) &&
      !f.startsWith("components/common/skeleton/")
  )

describe("first loads use skeletons", () => {
  it("no page, section or modal loads with text, a spinner or a blank", () => {
    // A scan that found nothing to read would pass for the wrong reason.
    expect(files.length).toBeGreaterThan(800)
    const found = files.flatMap((f) =>
      loaderProblems(f, readFileSync(join(SRC, f), "utf8")).map((p) => `${f}: ${p}`)
    )
    expect(found).toEqual([])
  })

  it("every exception still exists", () => {
    const known = new Set(files)
    expect([...Object.keys(SPINNERS), ...Object.keys(BLANK_UNTIL_KNOWN)].filter((f) => !known.has(f))).toEqual([])
  })

  it.each([
    [`<Text>Loading…</Text>`, "loading text"],
    [`<Text>\n  Loading your payable work…\n</Text>`, "loading text"],
    [`<div>Loading...</div>`, "loading text"],
    [`<Empty text="Loading" />`, "loading text"],
    [`{t("general.loading", x)}`, "translated loading text"],
    [`{t("partner.designs.media.loadingDesign")}`, "translated loading text"],
    [`<Spinner className="animate-spin" />`, "spinner"],
    [`{isPending ? null : <Form />}`, "blank while loading"],
    [`if (isPending || !data) return null`, "blank while loading"],
    [`<RouteDrawer>{ready && <EditForm />}</RouteDrawer>`, "blank while loading"],
    [`if (isLoading) {\n    return null\n  }`, "blank while loading"],
  ])("catches %s", (source, problem) => {
    expect(loaderProblems("routes/new/new.tsx", source)).toContain(problem)
  })

  it.each([
    `<Button isLoading={isPending}>Save</Button>`,
    `{isUploading ? "Uploading…" : "Upload"}`,
    `// Loading… would be wrong here`,
    `{isPending ? <ListSkeleton /> : <Rows />}`,
  ])("leaves %s alone", (source) => {
    expect(loaderProblems("routes/new/new.tsx", source)).toEqual([])
  })
})
