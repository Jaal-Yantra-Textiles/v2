/**
 * Pasted content brings its source's look along: a code editor's dark theme
 * (light-grey text, orange/blue tokens), a web page's fonts and backgrounds.
 * On our site that text came out white on white (the monopoly post,
 * 2026-12-02). Keep the structure (headings, lists, bold, italic, links) and
 * drop the styling, so the site's theme decides colour and type.
 */
const STYLE_PROPS_TO_DROP = [
  "color",
  "background",
  "background-color",
  "font-family",
  "font-size",
  "line-height",
  "caret-color",
  "white-space",
]

export function cleanPastedHtml(html: string): string {
  if (typeof DOMParser === "undefined" || !html) return html
  const doc = new DOMParser().parseFromString(html, "text/html")

  doc.body.querySelectorAll<HTMLElement>("[style]").forEach((el) => {
    for (const prop of STYLE_PROPS_TO_DROP) el.style.removeProperty(prop)
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style")
  })
  // <font color> / <font face> from old word processors
  doc.body.querySelectorAll("font").forEach((el) => {
    el.removeAttribute("color")
    el.removeAttribute("face")
    el.removeAttribute("size")
  })
  doc.body.querySelectorAll("[bgcolor]").forEach((el) => el.removeAttribute("bgcolor"))

  return doc.body.innerHTML
}
