"use client"

import { useEffect, useRef } from "react"

/**
 * Cloudflare Turnstile widget, rendered explicitly so it also works after a
 * client-side navigation. Calls `onToken` with each fresh (single-use) token.
 */
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string
      reset: (id?: string) => void
      remove: (id: string) => void
    }
  }
}

const SCRIPT_ID = "cf-turnstile-script"
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let s = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
    if (!s) {
      s = document.createElement("script")
      s.id = SCRIPT_ID
      s.src = SCRIPT_SRC
      s.async = true
      s.defer = true
      document.head.appendChild(s)
    }
    s.addEventListener("load", () => resolve())
    s.addEventListener("error", () => reject(new Error("Turnstile failed to load")))
  })
}

export default function TurnstileWidget({
  siteKey,
  action,
  onToken,
  onError,
}: {
  siteKey: string
  action: string
  onToken: (token: string) => void
  onError?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const onTokenRef = useRef(onToken)
  const onErrorRef = useRef(onError)
  onTokenRef.current = onToken
  onErrorRef.current = onError

  useEffect(() => {
    let cancelled = false
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile || widgetId.current) return
        widgetId.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          theme: "auto",
          callback: (t: string) => onTokenRef.current(t),
          "error-callback": () => onErrorRef.current?.(),
        })
      })
      .catch(() => onErrorRef.current?.())
    return () => {
      cancelled = true
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current)
      widgetId.current = null
    }
  }, [siteKey, action])

  return <div ref={ref} className="min-h-[65px]" />
}
