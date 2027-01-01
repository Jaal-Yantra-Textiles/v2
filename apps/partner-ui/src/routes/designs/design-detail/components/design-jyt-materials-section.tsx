import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"

import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import {
  JytMaterialLine,
  useDesignJytMaterials,
  useWithdrawJytMaterial,
} from "../../../../hooks/api/partner-jyt-materials"
import { usePayPurchaseBill } from "../../../../hooks/api/partner-purchases"
import { FabricMakerDrawer } from "./fabric-maker-drawer"
import { ParcelLine } from "../../../../components/work-orders/parcel-line"
import { describeJytLine } from "../../../../lib/jyt-material-line"

type Props = { design: PartnerDesign }

const money = (v: number) => `₹${Math.round(Number(v) || 0).toLocaleString("en-IN")}`
const qty = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000)

/**
 * #2990 — JYT's own material attached to this design (owner only).
 *
 * Each line says what it costs (material, JYT's fee, GST, freight apart),
 * whether it is paid, on account or waiting for money, and where the fabric
 * is. A line can be taken back until some of it is cut. Nothing attached =
 * nothing rendered.
 */
export const DesignJytMaterialsSection = ({ design }: Props) => {
  const { materials, isPending } = useDesignJytMaterials(design.id)
  const { mutateAsync: withdraw, isPending: withdrawing } = useWithdrawJytMaterial(design.id)
  const prompt = usePrompt()
  const { t } = useTranslation()
  const [choosing, setChoosing] = useState<JytMaterialLine | null>(null)

  if (isPending || !materials.length) return null

  const takeBack = async (line: JytMaterialLine) => {
    const paid = line.status === "active"
    const ok = await prompt({
      title: "Take this material back?",
      description: paid
        ? line.terms === "on_account"
          ? "It comes off what you owe JYT. The fabric goes back to JYT."
          : "You get a credit on this bill for it, not money back. The fabric goes back to JYT. Freight already spent stays billed."
        : "The fabric goes back to JYT and nothing is owed for it.",
      confirmText: "Take it back",
      cancelText: "Keep it",
    })
    if (!ok) return
    await withdraw(line.id, {
      onSuccess: ({ withdrawn }) =>
        toast.success(withdrawn.credited > 0 ? `Taken back. ${money(withdrawn.credited)} credited on the bill.` : "Taken back."),
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Material from JYT</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          JYT's own fabric set aside for this design. It stays JYT's: what is not cut goes back to JYT after the run.
        </Text>
      </div>
      {materials.map((line) => {
        const d = describeJytLine(line)
        return (
          <div key={line.id} className="flex flex-col gap-2 px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="small" weight="plus">
                {line.title ?? "Material"} · {qty(line.quantity)} {String(line.unit ?? "").toLowerCase()}
              </Text>
              <div className="flex flex-wrap items-center gap-1">
                <Badge size="2xsmall" color={d.color}>{d.status}</Badge>
                {d.where ? <Badge size="2xsmall">{d.where}</Badge> : null}
              </div>
            </div>
            {line.where === "on_the_way" ? <ParcelLine parcel={line.parcel} className="text-ui-fg-subtle txt-small break-words" /> : null}
            <Text size="small" className="text-ui-fg-subtle">
              {line.replaces_line_id
                ? "Free replacement for fabric that failed JYT's check."
                : `${line.cut_settlement ? "As attached: material" : "Material"} ${money(line.cost_amount)} + JYT fee ${money(line.fee_amount)} + GST ${money(line.gst_amount)}${
                    line.freight_amount ? ` + freight ${money(line.freight_amount)} ${line.freight_producer_share == null ? "(your half)" : "to the maker"}` : ""
                  } = ${money(line.amount + Math.floor(Number(line.freight_amount ?? 0)))}`}
            </Text>
            {d.note ? <Text size="small" className="text-ui-fg-subtle">{d.note}</Text> : null}
            {line.status === "awaiting_payment" && line.paid_with_making ? (
              <Text size="small" className="text-ui-fg-subtle">{t("partner.designs.fabricBill.onBill")}</Text>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {line.pay_link ? (
                <Button size="small" asChild>
                  <a href={line.pay_link} target="_blank" rel="noreferrer">
                    {/* Settled to the cut metres: the link asks for the lowered amount. */}
                    Pay {money(line.cut_settlement ? line.pay_amount ?? line.cut_settlement.new_amount : line.amount)}
                  </a>
                </Button>
              ) : line.status === "awaiting_payment" && line.bill_id && !line.paid_with_making ? (
                <PayLineButton billId={line.bill_id} amount={money(line.amount)} />
              ) : null}
              {/* On the design's bill it goes to the maker who was accepted. */}
              {(line.status === "active" || (line.status === "awaiting_payment" && !line.paid_with_making)) &&
              !line.maker &&
              line.where === "at_jyt" ? (
                <Button size="small" variant="secondary" onClick={() => setChoosing(line)}>
                  {t("partner.designs.fabricMaker.button")}
                </Button>
              ) : null}
              {d.canTakeBack ? (
                <Button size="small" variant="secondary" disabled={withdrawing} onClick={() => takeBack(line)}>
                  Take it back
                </Button>
              ) : null}
            </div>
          </div>
        )
      })}
      {choosing ? (
        <FabricMakerDrawer designId={design.id} line={choosing} onClose={() => setChoosing(null)} />
      ) : null}
    </Container>
  )
}

/** Fabric back on its own bill, with no open link yet: ask for one and open it. */
const PayLineButton = ({ billId, amount }: { billId: string; amount: string }) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = usePayPurchaseBill(billId)
  const pay = () =>
    mutateAsync(undefined, {
      onSuccess: ({ bill }) =>
        bill.pay_link
          ? window.open(bill.pay_link, "_blank", "noopener,noreferrer")
          : toast.error(bill.pay_link_reason ?? "We could not create the payment link. Please try again."),
      onError: (e) => toast.error(e.message),
    }).catch(() => {})
  return (
    <Button size="small" isLoading={isPending} onClick={() => void pay()}>
      {t("partner.designs.fabricBill.pay", { amount })}
    </Button>
  )
}
