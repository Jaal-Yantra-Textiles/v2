import { previewDocument } from "./preview-document"

export type PreviewWidth = "desktop" | "phone"

/**
 * The email as the buyer sees it. An empty `sandbox` gives it no permissions:
 * no scripts, no forms, no access to this page.
 */
export const PreviewFrame = ({ html, width }: { html: string; width: PreviewWidth }) => (
  <iframe
    title="Email preview"
    sandbox=""
    referrerPolicy="no-referrer"
    srcDoc={previewDocument(html)}
    className="shadow-elevation-card-rest mx-auto h-full shrink-0 rounded-lg bg-white"
    style={width === "phone" ? { width: 375, maxWidth: "100%" } : { width: "100%", minWidth: 640 }}
  />
)
