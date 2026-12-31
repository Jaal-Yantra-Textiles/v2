import { Badge, Button, Label, Prompt, RadioGroup, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import {
  EstimateRequest,
  MakerEstimate,
  useCancelEstimateRequest,
  useDecideSample,
} from "../../../../hooks/api/partner-estimate-requests"
import { money } from "../../../../lib/payment-submission-money"
import { sampleFirst, sampleFirstPath } from "../../../../lib/sample-first"

/** Ask once more, with room for a few words the maker will read. */
const NotePrompt = ({
  title,
  text,
  label,
  confirm,
  danger,
  isPending,
  blocked,
  children,
  onConfirm,
  onClose,
}: {
  title: string
  text: string
  label: string
  confirm: string
  danger?: boolean
  isPending: boolean
  /** Something above the note still has to be chosen. */
  blocked?: boolean
  children?: ReactNode
  onConfirm: (note: string | null) => void
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const id = useId()
  const [note, setNote] = useState("")
  return (
    <Prompt open onOpenChange={(open) => !open && !isPending && onClose()} variant={danger ? "danger" : "confirmation"}>
      <Prompt.Content>
        <Prompt.Header>
          <Prompt.Title>{title}</Prompt.Title>
          <Prompt.Description>{text}</Prompt.Description>
        </Prompt.Header>
        {children ? <div className="px-6 pt-4">{children}</div> : null}
        <div className="flex flex-col gap-y-1.5 px-6 pt-4">
          <Label size="xsmall" weight="plus" htmlFor={id}>
            {label}
          </Label>
          <Textarea id={id} value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Prompt.Footer>
          <Button size="small" variant="secondary" disabled={isPending} onClick={onClose}>
            {t("partner.designs.sample.back")}
          </Button>
          <Button
            size="small"
            variant={danger ? "danger" : "primary"}
            isLoading={isPending}
            disabled={blocked}
            onClick={() => onConfirm(note.trim() || null)}
          >
            {confirm}
          </Button>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}

/** "Sample, then 80 pieces": beside a stage that is for a sample. */
export const SampleBadge = ({ request }: { request: EstimateRequest }) => {
  const { t } = useTranslation()
  if (request.purpose !== "sample") return null
  return (
    <Badge size="2xsmall" color="purple">
      {t("partner.designs.sample.badge", { count: request.full_quantity ?? 0 })}
    </Badge>
  )
}

/** The maker's price for the full order, under their price for the sample. */
export const FullOrderLine = ({ estimate: e }: { estimate: MakerEstimate }) => {
  const { t } = useTranslation()
  const f = e.full_order
  if (!f) return null
  return (
    <>
      <Text size="small" className="text-ui-fg-subtle mt-1">
        {t("partner.designs.sample.fullPrice", {
          count: f.quantity,
          total: money(f.total, f.currency_code),
          each: money(f.unit_price, f.currency_code),
        })}
        {!f.holds
          ? ` ${t("partner.designs.sample.priceEnded")}`
          : f.firm_until
            ? ` ${t("partner.designs.sample.priceUntil", { date: new Date(f.firm_until).toLocaleDateString(undefined, { day: "numeric", month: "short" }) })}`
            : ""}
      </Text>
      {f.holds && f.days_if_approved ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.sample.priceAfterApproval", { days: f.days_if_approved })}
        </Text>
      ) : null}
    </>
  )
}

/** Ask this maker for a sample before their full order. It only opens the form; nothing is sent here. */
export const SampleFirst = ({
  request,
  estimate,
  all,
  designId,
}: {
  request: EstimateRequest
  estimate: MakerEstimate
  all: EstimateRequest[]
  designId: string
}) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const can = sampleFirst(request, estimate, all)
  if (can === "paid") {
    return (
      <Text size="small" className="text-ui-fg-subtle">
        {t("partner.designs.sampleFirst.paid")}
      </Text>
    )
  }
  if (can !== "ask") return null
  const go = async () => {
    const ok =
      estimate.state !== "accepted" ||
      (await prompt({
        title: t("partner.designs.sampleFirst.confirmTitle"),
        description: t("partner.designs.sampleFirst.confirmText"),
        confirmText: t("partner.designs.sampleFirst.confirm"),
        cancelText: t("actions.cancel"),
        variant: "confirmation",
      }))
    if (ok) navigate(sampleFirstPath(designId, estimate.response_id))
  }
  return (
    <Button size="small" variant="secondary" className="shrink-0" onClick={() => void go()}>
      {t("partner.designs.sampleFirst.ask")}
    </Button>
  )
}

/** After the checked sample: go on with the full order or stop; then what was decided. */
export const SampleDecision = ({ request, designId }: { request: EstimateRequest; designId: string }) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useDecideSample(designId)
  const [asking, setAsking] = useState<"approve" | "stop" | null>(null)
  const [fabric, setFabric] = useState("")
  const sample = request.sample
  if (!sample) return null
  const count = request.full_quantity ?? 0

  if (sample.decision) {
    const approved = sample.decision.decision === "approve"
    const jyt = approved ? (request.facets.materials ?? []).find(
          (m) => m.source === "jyt" && m.inventory_item_id && (!sample.fabrics || m.inventory_item_id === sample.full_order_fabric_id)
        ) : null
    return (
      <div className="bg-ui-bg-subtle flex flex-col gap-y-2 rounded-lg px-4 py-3">
        <Text size="small">
          {t(approved ? "partner.designs.sample.approved" : "partner.designs.sample.stopped", { count })}
          {sample.decision.notes ? <span className="text-ui-fg-subtle"> {sample.decision.notes}</span> : null}
        </Text>
        {jyt ? (
          <Button size="small" variant="secondary" className="w-fit" asChild>
            <Link to={`/designs/${designId}/add-inventory?item=${jyt.inventory_item_id}&pieces=${count}`}>
              {t("partner.designs.sample.takeRest", { count })}
            </Link>
          </Button>
        ) : null}
      </div>
    )
  }
  if (!sample.can_decide) return null
  const fabrics = sample.fabrics ?? []
  const failed = fabrics.filter((f) => f.state === "failed").map((f) => f.name).join(", ")
  const canStop = sample.can_stop !== false

  const decide = async (decision: "approve" | "stop", notes: string | null) => {
    try {
      await mutateAsync({ request_id: request.id, decision, notes, fabric_id: decision === "approve" && fabrics.length ? fabric : null })
      toast.success(t(decision === "approve" ? "partner.designs.sample.approvedToast" : "partner.designs.sample.stoppedToast"))
      setAsking(null)
    } catch (e: any) {
      toast.error(e?.message ?? "")
    }
  }

  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-3 rounded-lg px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <Text size="small" weight="plus">
          {t("partner.designs.sample.question")}
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.sample.questionHint", { count })}
        </Text>
        {failed ? (
          <Text size="small" className="text-ui-fg-subtle" data-testid="sample-fabrics-failed">
            {t(canStop ? "partner.designs.sample.fabricFailed" : "partner.designs.sample.fabricSettling", { names: failed })}
          </Text>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        {canStop ? (
          <Button size="small" variant="secondary" onClick={() => setAsking("stop")}>
            {t("partner.designs.sample.stop")}
          </Button>
        ) : null}
        <Button size="small" onClick={() => setAsking("approve")}>
          {t("partner.designs.sample.approve")}
        </Button>
      </div>
      {asking ? (
        <NotePrompt
          title={t(`partner.designs.sample.${asking}Title`)}
          text={t(`partner.designs.sample.${asking}Text`, { count })}
          label={t("partner.designs.sample.note")}
          confirm={t(asking === "approve" ? "partner.designs.sample.approve" : "partner.designs.sample.stop")}
          danger={asking === "stop"}
          isPending={isPending}
          blocked={asking === "approve" && fabrics.length > 0 && !fabric}
          onConfirm={(note) => void decide(asking, note)}
          onClose={() => setAsking(null)}
        >
          {asking === "approve" && fabrics.length ? (
            <div className="flex flex-col gap-y-2">
              <Text size="small" leading="compact" weight="plus">
                {t("partner.designs.sample.fabricPick", { count })}
              </Text>
              <RadioGroup value={fabric} onValueChange={setFabric} aria-label={t("partner.designs.sample.fabricPick", { count })}>
                {fabrics.map((f) => (
                  <RadioGroup.ChoiceBox
                    key={f.inventory_item_id}
                    value={f.inventory_item_id ?? ""}
                    disabled={f.state !== "passed"}
                    label={f.name}
                    description={t(`partner.designs.sample.fabricState.${f.state}`)}
                  />
                ))}
              </RadioGroup>
            </div>
          ) : null}
        </NotePrompt>
      ) : null}
    </div>
  )
}

/** Take the request back, until a price on it is accepted. */
export const CancelRequest = ({ request, designId }: { request: EstimateRequest; designId: string }) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useCancelEstimateRequest(designId)
  const [asking, setAsking] = useState(false)
  if (request.status !== "open" || request.cancelled_at || request.estimates.some((e) => e.accepted_at)) return null
  return (
    <>
      <Button size="small" variant="transparent" className="shrink-0" onClick={() => setAsking(true)}>
        {t("partner.designs.sample.cancel")}
      </Button>
      {asking ? (
        <NotePrompt
          title={t("partner.designs.sample.cancelTitle")}
          text={t("partner.designs.sample.cancelText")}
          label={t("partner.designs.sample.cancelReason")}
          confirm={t("partner.designs.sample.cancel")}
          danger
          isPending={isPending}
          onConfirm={async (reason) => {
            try {
              await mutateAsync({ request_id: request.id, reason })
              toast.success(t("partner.designs.sample.cancelled"))
              setAsking(false)
            } catch (e: any) {
              toast.error(e?.message ?? "")
            }
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>
  )
}
