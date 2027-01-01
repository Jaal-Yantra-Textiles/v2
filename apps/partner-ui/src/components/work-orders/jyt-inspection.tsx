import { Badge, Button, Drawer, Label, Switch, Text } from "@medusajs/ui"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { InspectionReport, InspectionRule, JobInspection } from "../../lib/inspection"
import { money } from "../../lib/payment-submission-money"

/** The switch for JYT's paid inspection. What it costs stands beside it, never behind a tap. */
export const InspectionSwitch = ({
  checked,
  disabled,
  sentTo,
  onChange,
  children,
}: {
  checked: boolean
  /** Our warehouse: the parcel's address while this is on. */
  sentTo?: { city: string | null } | null
  disabled?: boolean
  onChange: (on: boolean) => void
  /** The cost, in words. */
  children?: ReactNode
}) => {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="shadow-borders-base flex items-start gap-x-3 rounded-lg p-4" data-testid="jyt-inspection">
      <Switch id={id} size="small" className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-hint`} />
      <div className="flex min-w-0 flex-1 flex-col gap-y-1">
        <Label htmlFor={id} size="small" weight="plus">
          {t("partner.designs.inspection.label")}
        </Label>
        <Text size="small" className="text-ui-fg-subtle" id={`${id}-hint`}>
          {t("partner.designs.inspection.hint")}
        </Text>
        {children}
        {checked && sentTo ? (
          <Text size="small" className="text-ui-fg-subtle" data-testid="inspection-address">
            {sentTo.city ? t("partner.designs.inspection.sentTo", { city: sentTo.city }) : t("partner.designs.inspection.sentToJyt")}
          </Text>
        ) : null}
      </div>
    </div>
  )
}

/** The rule in words, for when there is no single amount yet. */
export const useInspectionRule = () => {
  const { t } = useTranslation()
  return (rule: InspectionRule, purpose: "production" | "sample") => {
    const m = (v: number) => money(v, "inr")
    return purpose === "sample"
      ? t("partner.designs.inspection.ruleSample", { fee: m(rule.sample_fee), gst: rule.gst_percent })
      : t("partner.designs.inspection.ruleOrder", {
          low: rule.low_percent,
          upTo: m(rule.low_up_to),
          high: rule.high_percent,
          least: m(rule.least_fee),
          gst: rule.gst_percent,
        })
  }
}

/** On a job: we owe the report, or here it is. Nothing before the maker has finished. */
export const InspectionOnJob = ({ inspection }: { inspection: JobInspection | null | undefined }) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const reports = inspection?.reports ?? []
  const latest = reports[reports.length - 1]
  if (!inspection || (!latest && !inspection.waiting_since)) return null
  return (
    <div
      className="bg-ui-bg-subtle flex flex-col gap-3 rounded-lg px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="inspection-on-job"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="small" leading="compact" weight="plus">
            {t(latest ? "partner.designs.inspection.reportTitle" : "partner.designs.inspection.label")}
          </Text>
          {latest && !inspection.waiting_since ? <ResultBadge report={latest} /> : null}
        </div>
        <Text size="small" className="text-ui-fg-subtle mt-1">
          {t(inspection.waiting_since ? "partner.designs.inspection.waiting" : "partner.designs.inspection.decide")}
        </Text>
      </div>
      {latest ? (
        <Button size="small" variant="secondary" className="w-fit shrink-0" onClick={() => setOpen(true)}>
          {t("partner.designs.inspection.read")}
        </Button>
      ) : null}
      {open ? (
        <Drawer open onOpenChange={setOpen}>
          <Drawer.Content>
            <Drawer.Header>
              <Drawer.Title>{t("partner.designs.inspection.reportTitle")}</Drawer.Title>
              <Drawer.Description className="txt-small text-ui-fg-subtle">{t("partner.designs.inspection.decide")}</Drawer.Description>
            </Drawer.Header>
            <Drawer.Body className="flex flex-1 flex-col divide-y overflow-y-auto">
              <InspectionReports reports={reports} />
            </Drawer.Body>
            <Drawer.Footer>
              <Button size="small" variant="secondary" onClick={() => setOpen(false)}>
                {t("actions.close")}
              </Button>
            </Drawer.Footer>
          </Drawer.Content>
        </Drawer>
      ) : null}
    </div>
  )
}

const ResultBadge = ({ report }: { report: InspectionReport }) => {
  const { t } = useTranslation()
  return (
    <Badge size="2xsmall" color={report.result === "passed" ? "green" : "red"}>
      {t(`partner.designs.inspection.${report.result}`)}
    </Badge>
  )
}

/** Newest first; an earlier one was before a rework. */
export const InspectionReports = ({ reports }: { reports: InspectionReport[] }) => {
  const { t } = useTranslation()
  return (
    <>
      {[...reports].reverse().map((r) => (
        <div key={r.id} className="flex flex-col gap-y-4 py-4 first:pt-0" data-testid="inspection-report">
          <div className="flex flex-wrap items-center gap-2">
            <ResultBadge report={r} />
            <Text size="small" className="text-ui-fg-subtle">
              {new Date(r.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
            </Text>
          </div>
          {r.notes ? (
            <Text size="small" className="whitespace-pre-line break-words">
              {r.notes}
            </Text>
          ) : null}
          {r.measurements.length ? (
            <div className="shadow-borders-base divide-y rounded-lg">
              {r.measurements.map((x, i) => (
                <div key={i} className="flex items-start justify-between gap-x-4 px-4 py-3">
                  <Text size="small" leading="compact" weight="plus" className="min-w-0 break-words">
                    {x.what}
                  </Text>
                  <Text size="small" leading="compact" className="shrink-0 text-right">
                    {x.found} {x.unit}
                    {x.asked != null ? (
                      <span className="text-ui-fg-subtle block">{t("partner.designs.inspection.asked", { size: `${x.asked} ${x.unit}` })}</span>
                    ) : null}
                  </Text>
                </div>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {r.photos.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                <img
                  src={url}
                  alt={t("partner.workOrders.quality.photo", { n: i + 1 })}
                  className="shadow-borders-base aspect-square w-full rounded-md object-cover"
                />
              </a>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}
