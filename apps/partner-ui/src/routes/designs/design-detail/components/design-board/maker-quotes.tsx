import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { EstimateRequest, MakerEstimate } from "../../../../../hooks/api/partner-estimate-requests"
import { type BoardQuotes, boardMoney, workName } from "../../../../../lib/design-board"
import { FinishedLine, type useEstimateActions } from "../design-estimates-section"
import { EstimateDrawer } from "../estimate-drawer"
import { FullOrderLine, SampleFirst } from "../sample-actions"
import { MakerFabricLine, SampleTotalLine } from "../sample-price-lines"

export const quotesAnchorId = (requestId: string) => `quotes-${requestId}`

type Stage = { request: EstimateRequest; stage: number; after: number | null; blocked: boolean }

/** The prices makers gave for one stage, side by side, to choose from. Shown only while there is a choice to make. */
export const MakerQuotes = ({
  quotes: { stage: s, quotes, lowest, waiting, fabric },
  actions,
  designId,
  showStage,
}: {
  quotes: BoardQuotes<Stage, MakerEstimate>
  actions: ReturnType<typeof useEstimateActions>
  designId: string
  /** More than one stage: say which one these prices are for. */
  showStage: boolean
}) => {
  const { t } = useTranslation()
  const [reading, setReading] = useState<MakerEstimate | null>(null)
  const { request } = s
  const id = quotesAnchorId(request.id)
  const heading = `${id}-heading`

  return (
    <Container id={id} role="region" aria-labelledby={heading} className="flex flex-col gap-y-4" data-testid="maker-quotes">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Heading level="h2" id={heading}>
          {t("partner.designs.board.quotes.heading")}
        </Heading>
        {showStage ? (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.board.quotes.stage", { n: s.stage, work: workName(request.facets.technique) })}
          </Text>
        ) : null}
        {request.purpose === "sample" ? (
          <Badge size="2xsmall" color="purple">
            {t("partner.designs.board.quotes.sample")}
          </Badge>
        ) : null}
      </div>

      <div className="jyt-quotes">
        {quotes.map((e) => {
          const lines = [
            e.unit_price == null
              ? null
              : e.quantity
              ? t("partner.designs.board.quotes.total", { total: boardMoney(e.total, e.currency_code), count: e.quantity })
              : t("partner.designs.board.quotes.totalOnly", { total: boardMoney(e.total, e.currency_code) }),
            Number(e.setup_fee) > 0
              ? t("partner.designs.board.quotes.setup", { amount: boardMoney(e.setup_fee, e.currency_code) })
              : null,
            e.lead_time_days ? t("partner.designs.board.work.days", { count: e.lead_time_days }) : null,
          ].filter(Boolean)
          return (
            <div
              key={e.response_id}
              data-testid={`quote-${e.response_id}`}
              className="border-ui-border-interactive bg-ui-bg-base flex min-w-0 flex-col gap-y-3 rounded-lg border p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Text size="small" weight="plus" className="min-w-0 break-words">
                  {e.maker.name ?? t("partner.designs.nextStep.maker")}
                </Text>
                {lowest != null && Number(e.total) === lowest ? (
                  <Badge size="2xsmall" color="green">
                    {t("partner.designs.plan.lowest")}
                  </Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <Heading level="h1" className="tabular-nums">
                  {boardMoney(e.unit_price ?? e.total, e.currency_code)}
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {e.unit_price != null
                    ? t("partner.designs.board.quotes.unit", { unit: e.unit ?? "piece" })
                    : e.quantity
                    ? t("partner.designs.board.work.pieces", { count: e.quantity })
                    : null}
                </Text>
              </div>
              <div className="flex-1">
                {lines.map((line) => (
                  <Text key={line} size="small">
                    {line}
                  </Text>
                ))}
                {fabric && !e.sample_price ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t(`partner.designs.board.quotes.${fabric === "included" ? "fabricIncluded" : "fabricNotIncluded"}`)}
                  </Text>
                ) : null}
                <FullOrderLine estimate={e} />
                <SampleTotalLine request={request} estimate={e} />
                <MakerFabricLine estimate={e} />
                <FinishedLine quote={actions.finishedOf(e)} currency={e.currency_code} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {s.blocked ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.board.work.acceptBlocked", { n: s.after ?? s.stage - 1 })}
                  </Text>
                ) : (
                  <Button size="small" disabled={actions.accepting} onClick={() => actions.onAccept(request, e)}>
                    {t("partner.designs.board.work.accept")}
                  </Button>
                )}
                <SampleFirst request={request} estimate={e} all={actions.all} designId={designId} />
                <Button
                  size="small"
                  variant="transparent"
                  onClick={() => setReading(e)}
                >
                  {t("partner.designs.board.quotes.open")}
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {waiting ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.board.quotes.waiting", { count: waiting })}
        </Text>
      ) : null}

      {reading ? (
        <EstimateDrawer
          request={request}
          estimate={reading}
          canAccept={!s.blocked}
          isPending={actions.accepting}
          onAccept={() => {
            setReading(null)
            actions.onAccept(request, reading)
          }}
          onClose={() => setReading(null)}
        />
      ) : null}
    </Container>
  )
}
