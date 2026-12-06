import { getBaseURL } from "@lib/util/env"
import type { Metadata } from "next"

const STORE_NAME = "Cici Label"

export const metadata: Metadata = {
  title: "Track your parcel",
  robots: { index: false, follow: false },
}

/**
 * Shell for the public tracking page. Deliberately outside `[countryCode]`:
 * it is reached from a courier link (or track.cicilabel.com) by someone who may
 * never have visited the store, so it carries no region, cart or account.
 */
export default function TrackLayout({ children }: { children: React.ReactNode }) {
  // Absolute, so the link leaves track.cicilabel.com for the store.
  const storeUrl = getBaseURL()

  return (
    <div className="min-h-screen bg-ui-bg-subtle flex flex-col">
      <header className="border-b border-ui-border-base bg-ui-bg-base">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between px-4">
          <a
            href={storeUrl}
            className="txt-compact-medium font-semibold uppercase tracking-wide text-ui-fg-base"
          >
            {STORE_NAME}
          </a>
          <span className="txt-compact-small text-ui-fg-subtle">Parcel tracking</span>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-ui-border-base bg-ui-bg-base">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-1 px-4 py-4 txt-compact-small text-ui-fg-muted">
          <span>
            Questions about your order?{" "}
            <a href={storeUrl} className="underline hover:text-ui-fg-base">
              Visit {STORE_NAME}
            </a>
          </span>
        </div>
      </footer>
    </div>
  )
}
