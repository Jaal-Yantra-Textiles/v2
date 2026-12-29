import { parseIndex, type GuideIndex } from "./pure"

/**
 * The published partner guides, read from the website itself. A guide that is
 * not public is not in the file, so it can never reach an answer.
 */
const DEFAULT_URL = "https://www.jaalyantra.com/docs/search-index.json"
const FRESH_MS = 10 * 60_000
const RETRY_MS = 60_000
const MAX_CHARS = 2_000_000

let held: { index: GuideIndex | null; nextFetchAt: number; url: string } | null = null
let inFlight: Promise<GuideIndex | null> | null = null

const load = async (url: string): Promise<GuideIndex> => {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "jyt-docs-ask/1.0" },
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  })
  if (!res.ok) throw new Error(`guide index answered ${res.status}`)
  const raw = await res.text()
  if (raw.length > MAX_CHARS) throw new Error("guide index is too large")
  return parseIndex(raw)
}

/** Null only when it was never readable; otherwise the last good copy. */
export const getGuideIndex = async (warn?: (m: string) => void): Promise<GuideIndex | null> => {
  const url = process.env.DOCS_SEARCH_INDEX_URL?.trim() || DEFAULT_URL
  if (held?.url === url && Date.now() < held.nextFetchAt) return held.index
  inFlight ??= load(url)
    .then((index) => {
      held = { index, url, nextFetchAt: Date.now() + FRESH_MS }
      return index as GuideIndex | null
    })
    .catch((e: any) => {
      warn?.(`[docs-ask] could not read the guide index: ${e?.message ?? e}`)
      const index = held?.url === url ? held.index : null
      held = { index, url, nextFetchAt: Date.now() + RETRY_MS }
      return index
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

export const forgetGuideIndex = () => {
  held = null
}
