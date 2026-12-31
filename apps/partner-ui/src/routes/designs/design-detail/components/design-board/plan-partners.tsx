import { Avatar, Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { type DesignPlan, type PlanPartner, type Say, daysText, partnerTileKey } from "../../../../../lib/design-plan"
import type { PlanHighlight } from "./use-plan-highlight"

/** What a partner does here, and how long it takes: "Weaves the fabric, 20 to 30 days". */
export const partnerWork = (p: PlanPartner, t: Say): string =>
  [t(`partner.designs.activity.role.${p.role}`), daysText(p.days, t) ?? t("partner.designs.activity.days.unknown")].join(", ")

/** Where each one is, as the server says it. A state without words here is left out. */
const STATES: Record<string, "green" | "orange" | "blue" | "grey"> = {
  sample_fabric_ready: "green",
  to_be_ordered: "grey",
  weaving: "blue",
  fabric_sent: "blue",
  fabric_at_maker: "green",
  price_in: "orange",
  price_accepted: "blue",
  job_given: "blue",
  making: "blue",
  made: "blue",
  sent: "blue",
  done: "green",
}

/** Who works on this order, by name, and JYT. */
export const PlanPartners = ({ plan, highlight }: { plan: DesignPlan; highlight: PlanHighlight }) => {
  const { t } = useTranslation()
  const say = t as unknown as Say
  const cards = [
    ...plan.partners.map((p) => ({ key: p.id, tile: partnerTileKey(p.id), name: p.name, text: partnerWork(p, say), state: p.state })),
    { key: "jyt", tile: "jyt", name: t("partner.designs.activity.who.jyt"), text: t("partner.designs.activity.role.jyt"), state: "" },
  ]
  return (
    <section className="flex flex-col gap-y-3" aria-labelledby="jyt-partners" data-testid="design-partners">
      <Heading level="h2" id="jyt-partners" className="px-1 pt-3">
        {t("partner.designs.activity.partners")}
      </Heading>
      <div className="jyt-quotes">
        {cards.map((c) => (
          <Container key={c.key} className="jyt-partner flex items-start gap-x-3 p-4" {...highlight.tile(c.tile)}>
            <Avatar variant="squared" fallback={c.name.charAt(0).toUpperCase()} />
            <div className="min-w-0">
              <Text size="small" weight="plus" className="break-words">
                {c.name}
              </Text>
              <Text size="small" className="text-ui-fg-subtle break-words">
                {c.text}
              </Text>
              {STATES[c.state] ? (
                <StatusBadge color={STATES[c.state]} className="mt-2">
                  {say(`partner.designs.activity.partnerState.${c.state}`)}
                </StatusBadge>
              ) : null}
            </div>
          </Container>
        ))}
      </div>
    </section>
  )
}
