import { Button, Input, Text, Textarea, toast } from "@medusajs/ui"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useSearchMakers } from "../../hooks/api/partner-makers"
import { useAddRunPhotos, useSwapJobMaker } from "../../hooks/api/partner-production-runs"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { copyPickedFiles } from "../../lib/pick-files"
import { money } from "../../lib/payment-submission-money"
import { TextSkeleton } from "../common/skeleton"

/** `estimate_job.swap` from GET /partners/production-runs/:id (founder 2026-12-28, swap shape A). */
export type ProducerJobSwap = {
  can_swap: boolean
  stall_days: number
  available_at: string | null
  swapped_in: boolean
  waiting_for_accept: boolean
  declined: boolean
  declined_reason?: string | null
  quantity: number
  unit_rate: number | null
}

type Props = {
  producerRunId: string
  makerRunId: string
  makerName: string | null
  currency: string | null
  swap: ProducerJobSwap
}

export type PickedMaker = { id: string; name: string }

/**
 * Search for a maker who takes outside work and pick one. Shared by the
 * stalled-maker swap and the transit-loss replacement (founder 2026-12-28).
 */
export const MakerPicker = ({
  value,
  onChange,
}: {
  value: PickedMaker | null
  onChange: (maker: PickedMaker) => void
}) => {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const { makers, isFetching } = useSearchMakers({ q: q.trim() || undefined })
  const pick = value
  const setPick = onChange
  return (
    <div className="flex flex-col gap-y-3">
      <Input
        size="small"
        placeholder={t("partner.workOrders.makerSwap.searchPlaceholder")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {q.trim() ? (
        <div className="flex max-h-56 flex-col gap-y-1 overflow-y-auto">
          {isFetching ? (
            <TextSkeleton characters={28} />
          ) : makers.length === 0 ? (
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.workOrders.makerSwap.noMakers")}
            </Text>
          ) : (
            makers.map((m) => (
              <button
                key={m.partner.id}
                type="button"
                onClick={() => setPick({ id: m.partner.id, name: m.partner.name })}
                className={
                  "txt-compact-small rounded-md px-3 py-2 text-left " +
                  (pick?.id === m.partner.id
                    ? "bg-ui-bg-highlight text-ui-fg-base"
                    : "hover:bg-ui-bg-base-hover text-ui-fg-subtle")
                }
              >
                {m.partner.name}
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The producer's side of a stalled maker: after `stall_days` with no progress
 * they move the job to another maker, who takes the rest at the old agreed
 * rate. The server checks everything again on the swap itself.
 */
export const EstimateJobSwap = ({ producerRunId, makerRunId, makerName, currency, swap }: Props) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null)
  const [reason, setReason] = useState("")
  const { mutate, isPending } = useSwapJobMaker(makerRunId, producerRunId, {
    onSuccess: () => {
      toast.success(t("partner.workOrders.makerSwap.sent", { name: pick?.name ?? "" }))
      setOpen(false)
      setPick(null)
      setReason("")
    },
    onError: (e) => toast.error(extractErrorMessage(e)),
  })

  const rate = swap.unit_rate != null ? money(swap.unit_rate, currency) : null

  if (swap.waiting_for_accept) {
    return (
      <Text size="small" className="text-ui-fg-subtle">
        {t("partner.workOrders.makerSwap.waiting", { name: makerName ?? "" })}
      </Text>
    )
  }

  if (!swap.can_swap) return null

  return (
    <div className="bg-ui-bg-base shadow-borders-base flex flex-col gap-y-3 rounded-lg p-4">
      <Text size="small" weight="plus">
        {swap.declined
          ? t("partner.workOrders.makerSwap.declined")
          : t("partner.workOrders.makerSwap.stalled", { days: swap.stall_days })}
      </Text>
      {swap.declined && swap.declined_reason ? (
        <Text size="small" className="text-ui-fg-subtle break-words">
          {t("partner.workOrders.makerSwap.declinedReason", { reason: swap.declined_reason })}
        </Text>
      ) : null}
      <Text size="small" className="text-ui-fg-subtle">
        {rate
          ? t("partner.workOrders.makerSwap.sameRate", { rate })
          : t("partner.workOrders.makerSwap.sameRateNoFigure")}
      </Text>

      {!open ? (
        <Button size="small" variant="secondary" className="w-fit" onClick={() => setOpen(true)}>
          {t("partner.workOrders.makerSwap.button")}
        </Button>
      ) : (
        <div className="flex flex-col gap-y-3">
          <MakerPicker value={pick} onChange={setPick} />
          <Textarea
            placeholder={t("partner.workOrders.makerSwap.reasonPlaceholder")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-x-2">
            <Button
              size="small"
              disabled={!pick || reason.trim().length < 3}
              isLoading={isPending}
              onClick={() => pick && mutate({ new_maker_id: pick.id, reason: reason.trim() })}
            >
              {pick
                ? t("partner.workOrders.makerSwap.confirm", { name: pick.name })
                : t("partner.workOrders.makerSwap.pickFirst")}
            </Button>
            <Button size="small" variant="transparent" onClick={() => setOpen(false)}>
              {t("partner.workOrders.makerSwap.cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Producer photos on the job's run (founder 2026-12-28). Bytes are copied at
 * pick time: Safari empties a picked file once its input is cleared (#3075).
 */
export const EstimateJobPhotos = ({ makerRunId }: { makerRunId: string }) => {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const { mutate, isPending } = useAddRunPhotos(makerRunId, {
    onSuccess: (data) =>
      toast.success(t("partner.workOrders.runPhotos.added", { count: data.files?.length ?? 0 })),
    onError: (e) => toast.error(extractErrorMessage(e)),
  })

  const onPick = async (list: FileList | null) => {
    const usable = await copyPickedFiles(list)
    if (input.current) input.current.value = ""
    if (usable.length) mutate(usable)
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void onPick(e.target.files)}
      />
      <Button size="small" variant="secondary" isLoading={isPending} onClick={() => input.current?.click()}>
        {t("partner.workOrders.runPhotos.button")}
      </Button>
    </div>
  )
}
