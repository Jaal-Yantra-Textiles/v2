/**
 * The size sheet PDF for a run (#3008).
 *
 * The portal signs in with a token, so a plain link to the PDF would open
 * signed out. The file is fetched with the session and handed to the browser
 * as a download.
 */
import { sdk } from "./client"

const FALLBACK_NAME = "size-sheet.pdf"

/** The file name the server put in Content-Disposition, or a safe default. */
export function sizeSheetFileNameFrom(disposition?: string | null): string {
  if (!disposition) return FALLBACK_NAME
  const star = disposition.match(/filename\*=(?:UTF-8'')?([^;]+)/i)?.[1]
  const plain = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  let name = plain?.trim()
  if (star) {
    try {
      name = decodeURIComponent(star.trim().replace(/^"|"$/g, ""))
    } catch {
      // keep the plain name
    }
  }
  if (!name) return FALLBACK_NAME
  // Never trust a path from a header.
  name = name.replace(/[\\/]/g, "-")
  return name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`
}

/** Fetch the run's size sheet and return it as a blob with its file name. */
export async function fetchRunSizeSheet(
  runId: string
): Promise<{ blob: Blob; fileName: string }> {
  // A non-JSON `accept` makes the SDK hand back the raw Response.
  const res = await sdk.client.fetch<Response>(
    `/partners/production-runs/${encodeURIComponent(runId)}/size-sheet`,
    { method: "GET", headers: { accept: "application/pdf" } }
  )
  const type = res.headers?.get?.("content-type") || ""
  if (!type.includes("pdf")) {
    throw new Error("The size sheet did not come back as a PDF.")
  }
  const blob = await res.blob()
  if (!blob.size) {
    throw new Error("The size sheet came back empty.")
  }
  return {
    blob,
    fileName: sizeSheetFileNameFrom(res.headers.get("content-disposition")),
  }
}

/** Save a blob through a temporary link (works after an await, unlike a popup). */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = fileName
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser time to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
