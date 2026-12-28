import { Button, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { useChooseTransitLoss, usePartnerTransitLosses, type PartnerTransitLoss } from "../../hooks/api/partner-transit-losses"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { MakerPicker, type PickedMaker } from "./estimate-job-swap"
import { money } from "../../lib/payment-submission-money"

/**
 * Founder 2026-12-28 — pieces of this job lost on the way between makers.
 * JYT covers them; the producer chooses, once: credit off their next
 * production bill, or a replacement job for the lost pieces (the same maker,
 * at no cost to them). The server checks everything again.
 */
export const EstimateJobTransitLosses = ({ producerRunId }: { producerRunId: string }) => {
  const { transitLosses } = usePartnerTransitLosses(producerRunId)
  if (!transitLosses.length) return null
  return (
    <div className="flex flex-col gap-y-3">
      {transitLosses.map((loss) => (
        <TransitLossRow key={loss.id} loss={loss} producerRunId={producerRunId} />
      ))}
    </div>
  )
}

const TransitLossRow = ({ loss, producerRunId }: { loss: PartnerTransitLoss; producerRunId: string }) => {
  const [confirming, setConfirming] = useState<"credit" | "replacement" | null>(null)
  // Replacement: the maker who made the pieces by default, or one the producer picks.
  const [otherMaker, setOtherMaker] = useState(false)
  const [maker, setMaker] = useState<PickedMaker | null>(null)
  const back = () => {
    setConfirming(null)
    setOtherMaker(false)
    setMaker(null)
  }
  const cur = loss.currency_code
  const { mutate, isPending } = useChooseTransitLoss(producerRunId, {
    onSuccess: (_d, v) => {
      toast.success(
        v.choice === "credit"
          ? `${money(loss.amount, cur)} will come off your next production bill.`
          : `A replacement job for the lost pieces went to ${v.maker_partner_id && maker ? maker.name : "the maker"}.`
      )
      back()
    },
    onError: (e) => toast.error(extractErrorMessage(e)),
  })
  const pieces = `${loss.pieces_lost} piece${loss.pieces_lost === 1 ? "" : "s"}`

  return (
    <div className="bg-ui-bg-base shadow-borders-base flex flex-col gap-y-2 rounded-lg p-4">
      <Text size="small" weight="plus">
        {pieces} lost in transit ({money(loss.amount, cur)})
      </Text>
      {loss.producer_choice === "credit" ? (
        <Text size="small" className="text-ui-fg-subtle">
          Taken as credit.{" "}
          {loss.credit_remaining && loss.credit_remaining > 0
            ? `${money(loss.credit_remaining, cur)} comes off your next production bill.`
            : "Used on a production bill."}
        </Text>
      ) : loss.producer_choice === "replacement" ? (
        <Text size="small" className="text-ui-fg-subtle">
          A replacement job for the lost {pieces} went to the maker, at JYT's cost.
        </Text>
      ) : loss.choices.length ? (
        <>
          <Text size="small" className="text-ui-fg-subtle">
            JYT covers this. Choose once: credit on your next production, or the maker remakes the{" "}
            {pieces} at no cost to you.
          </Text>
          {confirming === "replacement" ? (
            <div className="flex flex-col gap-y-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="small"
                  variant={otherMaker ? "secondary" : "primary"}
                  onClick={() => {
                    setOtherMaker(false)
                    setMaker(null)
                  }}
                >
                  The same maker
                </Button>
                <Button size="small" variant={otherMaker ? "primary" : "secondary"} onClick={() => setOtherMaker(true)}>
                  Another maker
                </Button>
              </div>
              {otherMaker ? <MakerPicker value={maker} onChange={setMaker} /> : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="small"
                  isLoading={isPending}
                  disabled={otherMaker && !maker}
                  onClick={() =>
                    mutate({
                      id: loss.id,
                      choice: "replacement",
                      ...(otherMaker && maker ? { maker_partner_id: maker.id } : {}),
                    })
                  }
                >
                  {otherMaker
                    ? maker
                      ? `Yes, ${maker.name} remakes the ${pieces}`
                      : "Pick a maker first"
                    : `Yes, the same maker remakes the ${pieces}`}
                </Button>
                <Button size="small" variant="transparent" onClick={back}>
                  Back
                </Button>
              </div>
            </div>
          ) : confirming === "credit" ? (
            <div className="flex flex-wrap gap-2">
              <Button size="small" isLoading={isPending} onClick={() => mutate({ id: loss.id, choice: "credit" })}>
                {`Yes, take ${money(loss.amount, cur)} as credit`}
              </Button>
              <Button size="small" variant="transparent" onClick={back}>
                Back
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="small" variant="secondary" onClick={() => setConfirming("credit")}>
                Take as credit
              </Button>
              <Button size="small" variant="secondary" onClick={() => setConfirming("replacement")}>
                Remake the pieces
              </Button>
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}
