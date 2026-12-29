import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import type { ServerCheck } from "../../../hooks/api/dedicated"
import { useDate } from "../../../hooks/use-date"
import { StatusRow } from "./status-row"

const COLOR = { ready: "green", needs_you: "orange", needs_jyt: "blue", not_checked: "grey" } as const

/** What is needed to make things on JYT from the partner's own server. The words come from JYT. */
export const ServerChecklist = ({ items }: { items: ServerCheck[] }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  return (
    <Container className="divide-y p-0" data-testid="dedicated-checklist">
      <div className="px-6 py-4">
        <Heading level="h2">{t("partner.dedicated.checklist.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.dedicated.checklist.summary", {
            ready: items.filter((i) => i.state === "ready").length,
            total: items.length,
          })}
        </Text>
      </div>
      {items.map((item) => (
        <StatusRow
          key={item.key}
          testId={`dedicated-check-${item.key}`}
          label={item.title}
          detail={
            <>
              {item.detail}
              {item.at && item.state !== "ready" ? (
                <> {t("partner.dedicated.checklist.when", { date: getFullDate({ date: item.at, includeTime: true }) })}</>
              ) : null}
            </>
          }
          badge={
            <Badge color={COLOR[item.state]} size="2xsmall">
              {t(`partner.dedicated.checklist.state.${item.state}`)}
            </Badge>
          }
          action={
            item.action && item.state !== "ready" ? (
              <Button size="small" variant="secondary" asChild>
                <Link to={item.action.to}>{item.action.label}</Link>
              </Button>
            ) : null
          }
        />
      ))}
    </Container>
  )
}
