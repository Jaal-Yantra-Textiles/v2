import { ArrowUpMini, Sparkles } from "@medusajs/icons"
import { IconButton, Kbd } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

/**
 * The search bar at the top of Home. It is the Assistant: whatever the
 * partner types opens the Assistant with that question already asked. The
 * question travels as router state, never in the URL.
 */
export const AskBar = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [text, setText] = useState("")

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const ask = text.trim()
    navigate("/assistant", ask ? { state: { ask } } : undefined)
  }

  return (
    <form
      onSubmit={submit}
      role="search"
      className="bg-ui-bg-base shadow-elevation-card-rest focus-within:shadow-borders-interactive-with-active flex items-center gap-x-3 rounded-xl px-4 py-2.5 transition-shadow"
    >
      <Sparkles className="text-ui-fg-subtle shrink-0" />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("partner.home.askPlaceholder")}
        aria-label={t("partner.home.askPlaceholder")}
        className="txt-compact-medium text-ui-fg-base placeholder:text-ui-fg-muted min-w-0 flex-1 bg-transparent outline-none"
      />
      <Kbd className="hidden sm:inline-flex">↵</Kbd>
      <IconButton type="submit" size="small" variant="primary" aria-label={t("partner.home.askSend")}>
        <ArrowUpMini />
      </IconButton>
    </form>
  )
}
