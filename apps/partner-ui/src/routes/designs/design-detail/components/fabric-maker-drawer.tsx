import { Button, Drawer, Label, RadioGroup, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { InfoLayer } from "../../../../components/common/info-layer"
import { StackedModalProvider } from "../../../../components/modals/stacked-modal-provider"
import { MakerPicker, type PickedMaker } from "../../../../components/work-orders/estimate-job-swap"
import { useDesignEstimateRequests } from "../../../../hooks/api/partner-estimate-requests"
import { useSetJytMaterialMaker, type JytMaterialLine } from "../../../../hooks/api/partner-jyt-materials"
import { extractErrorMessage } from "../../../../lib/extract-error-message"

/** Who JYT sends this fabric to. Set once: moving it later is arranged by JYT. */
export const FabricMakerDrawer = ({
  designId,
  line,
  onClose,
}: {
  designId: string
  line: JytMaterialLine
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const { estimate_requests } = useDesignEstimateRequests(designId)
  const [pick, setPick] = useState<PickedMaker | null>(null)
  const save = useSetJytMaterialMaker(designId)

  const onJob = new Map(
    estimate_requests
      .flatMap((r) => r.estimates)
      .filter((e) => e.state === "accepted" && e.job?.maker_run_status !== "completed" && e.job?.maker_run_status !== "cancelled")
      .map((e): [string, PickedMaker] => [e.maker.id, { id: e.maker.id, name: e.maker.name ?? e.maker.id }])
  )
  if (pick) onJob.set(pick.id, pick)
  const makers = [...onJob.values()]

  const send = async () => {
    if (!pick) return
    try {
      await save.mutateAsync({ line_id: line.id, maker_partner_id: pick.id })
      toast.success(t("partner.designs.fabricMaker.saved", { name: pick.name }))
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <StackedModalProvider onOpenChange={() => {}}>
          <Drawer.Header>
            <Drawer.Title>{t("partner.designs.fabricMaker.title")}</Drawer.Title>
            <Drawer.Description className="txt-small text-ui-fg-subtle">
              {t("partner.designs.fabricMaker.text", { material: line.title ?? "" })}
            </Drawer.Description>
          </Drawer.Header>
          <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
            {makers.length ? (
              <RadioGroup
                aria-label={t("partner.designs.fabricMaker.title")}
                value={pick?.id ?? ""}
                onValueChange={(id) => setPick(onJob.get(id) ?? null)}
              >
                {makers.map((m) => (
                  <div key={m.id} className="flex items-center gap-x-3">
                    <RadioGroup.Item id={`fabric-${m.id}`} value={m.id} />
                    <Label size="small" htmlFor={`fabric-${m.id}`}>
                      {m.name}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            ) : null}
            <InfoLayer
              id="find-maker"
              link={t(makers.length ? "partner.designs.fabricMaker.another" : "partner.designs.fabricMaker.find")}
              title={t("partner.designs.fabricMaker.find")}
            >
              <MakerPicker value={pick} onChange={setPick} />
            </InfoLayer>
            <Text size="small" className="text-ui-fg-error">
              {t("partner.designs.fabricMaker.once")}
            </Text>
          </Drawer.Body>
          <Drawer.Footer>
            <Button size="small" variant="secondary" onClick={onClose}>
              {t("actions.cancel")}
            </Button>
            <Button size="small" disabled={!pick} isLoading={save.isPending} onClick={() => void send()}>
              {pick
                ? t("partner.designs.fabricMaker.send", { name: pick.name })
                : t("partner.workOrders.makerSwap.pickFirst")}
            </Button>
          </Drawer.Footer>
        </StackedModalProvider>
      </Drawer.Content>
    </Drawer>
  )
}
