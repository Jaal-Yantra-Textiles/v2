import { TriangleRightMini } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { SectionSkeleton } from "../../../components/common/skeleton"
import { PartnerAsk, usePartnerAsks } from "../../../hooks/api/partner-asks"

/**
 * #3041 — "Waiting on you": the few things the partner has to do, at the top
 * of Home. One tap opens the page where they do it. At most five rows here;
 * the rest sit behind "See all". Plain words only: no ids, no status labels.
 */
export const HOME_ASKS_SHOWN = 5

/** PURE. The short time note on the right of a row. */
export function askWhen(
  ask: Pick<PartnerAsk, "due_at" | "age_days">,
  t: (key: string, fallback: string, opts?: Record<string, unknown>) => string,
  now: Date = new Date()
): string | null {
  if (ask.due_at) {
    const due = new Date(ask.due_at)
    if (Number.isFinite(due.getTime())) {
      if (due.getTime() < now.getTime()) return t("partner.asks.overdue", "Overdue")
      return t("partner.asks.dueOn", "Due {{date}}", {
        date: due.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      })
    }
  }
  if (ask.age_days == null) return null
  if (ask.age_days === 0) return t("partner.asks.today", "Today")
  if (ask.age_days === 1) return t("partner.asks.oneDay", "1 day")
  return t("partner.asks.days", "{{count}} days", { count: ask.age_days })
}

const AskRow = ({ ask, onOpen }: { ask: PartnerAsk; onOpen: (a: PartnerAsk) => void }) => {
  const { t } = useTranslation()
  const when = askWhen(ask, t as any)
  return (
    <button
      type="button"
      onClick={() => onOpen(ask)}
      className="hover:bg-ui-bg-base-hover focus-visible:shadow-borders-focus flex w-full items-center justify-between gap-x-4 px-6 py-3 text-left outline-none transition-colors"
      data-testid="waiting-on-you-row"
    >
      <div className="flex min-w-0 flex-col">
        <Text size="small" leading="compact" weight="plus" className="truncate">
          {ask.title}
        </Text>
        {ask.line && (
          <Text size="small" leading="compact" className="text-ui-fg-subtle truncate">
            {ask.line}
          </Text>
        )}
      </div>
      <div className="text-ui-fg-muted flex shrink-0 items-center gap-x-2">
        {when && (
          <Text size="small" leading="compact" className="text-ui-fg-muted">
            {when}
          </Text>
        )}
        <TriangleRightMini />
      </div>
    </button>
  )
}

export const HomeWaitingOnYou = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data, isPending, isError } = usePartnerAsks()
  const [allOpen, setAllOpen] = useState(false)

  if (isPending) return <SectionSkeleton rows={3} amount />
  // Quiet on error: Home must never break on this block.
  if (isError || !data) return null

  const asks = data.asks ?? []
  const shown = asks.slice(0, HOME_ASKS_SHOWN)
  const open = (ask: PartnerAsk) => {
    setAllOpen(false)
    navigate(ask.web_path)
  }

  return (
    <Container className="divide-y p-0" data-testid="waiting-on-you">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div className="flex flex-col">
          <Heading level="h2">{t("partner.asks.heading", "Waiting on you")}</Heading>
          {asks.length > 0 && (
            <Text size="small" className="text-ui-fg-subtle">
              {asks.length === 1
                ? t("partner.asks.countOne", "1 thing needs you")
                : t("partner.asks.count", "{{count}} things need you", { count: asks.length })}
            </Text>
          )}
        </div>
        {asks.length > HOME_ASKS_SHOWN && (
          <Button size="small" variant="secondary" onClick={() => setAllOpen(true)} data-testid="waiting-on-you-all">
            {t("partner.asks.seeAll", "See all")}
          </Button>
        )}
      </div>

      {asks.length === 0 ? (
        <div className="px-6 py-4" data-testid="waiting-on-you-empty">
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              "partner.asks.empty",
              "Nothing is waiting on you. New jobs, payments and deliveries will show up here."
            )}
          </Text>
        </div>
      ) : (
        shown.map((ask) => <AskRow key={ask.id} ask={ask} onOpen={open} />)
      )}

      {data.partial?.length > 0 && (
        <div className="px-6 py-3">
          <Text size="xsmall" className="text-ui-fg-muted">
            {t("partner.asks.partial", "Some items could not be loaded just now. Refresh to try again.")}
          </Text>
        </div>
      )}

      <Drawer open={allOpen} onOpenChange={setAllOpen}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>{t("partner.asks.heading", "Waiting on you")}</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="divide-y overflow-y-auto p-0">
            {asks.map((ask) => (
              <AskRow key={ask.id} ask={ask} onOpen={open} />
            ))}
          </Drawer.Body>
        </Drawer.Content>
      </Drawer>
    </Container>
  )
}
