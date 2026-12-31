import { Heading, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams, useSearchParams } from "react-router-dom"

import { CardGridSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { useJytMaterials } from "../../../hooks/api/partner-jyt-materials"
import { AddInventoryForm } from "./components/add-inventory-form"
import { TakeFromJyt } from "./components/take-from-jyt"

/**
 * The one place to say what a design is made of (#2753): take fabric from JYT
 * (photo, price, metres, set aside and billed), or name fabric you already
 * have. A partner JYT cannot sell to sees why, and names their own.
 */
export const DesignAddInventory = () => {
  const { id } = useParams()
  return <RouteFocusModal>{id ? <AddMaterial designId={id} /> : null}</RouteFocusModal>
}

const AddMaterial = ({ designId }: { designId: string }) => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const { handleSuccess } = useRouteModal()
  const { data, isPending } = useJytMaterials()
  const [tab, setTab] = useState(searchParams.get("from") === "own" ? "own" : "jyt")
  const fromJyt = !!data?.available

  const header = (
    <RouteFocusModal.Header>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <RouteFocusModal.Title asChild>
          <Heading level="h1">{t("partner.designs.addInventory.heading")}</Heading>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">
          {t("partner.designs.addInventory.hint")}
        </RouteFocusModal.Description>
        {fromJyt ? (
          <Tabs.List>
            <Tabs.Trigger value="jyt">{t("partner.designs.addInventory.tabs.jyt")}</Tabs.Trigger>
            <Tabs.Trigger value="own">{t("partner.designs.addInventory.tabs.own")}</Tabs.Trigger>
          </Tabs.List>
        ) : null}
      </div>
    </RouteFocusModal.Header>
  )

  return (
    <Tabs value={fromJyt ? tab : "own"} onValueChange={setTab} className="flex size-full flex-col overflow-hidden">
      {header}
      {isPending ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <CardGridSkeleton />
        </div>
      ) : (
        <>
          {fromJyt ? (
            <Tabs.Content value="jyt" className="min-h-0 flex-1 overflow-y-auto">
              <TakeFromJyt
                designId={designId}
                data={data}
                item={searchParams.get("item")}
                pieces={searchParams.get("pieces")}
                perPiece={searchParams.get("per_piece")}
                quantity={searchParams.get("quantity")}
                ask={searchParams.get("ask")}
                onDone={() => handleSuccess()}
                onOwn={() => setTab("own")}
              />
            </Tabs.Content>
          ) : null}
          <Tabs.Content value="own" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            <Text size="small" className="text-ui-fg-subtle border-b px-4 py-3 sm:px-6">
              {!fromJyt && data?.reason ? `${data.reason} ` : ""}
              {t("partner.designs.addInventory.ownHint")}
            </Text>
            <AddInventoryForm designId={designId} />
          </Tabs.Content>
        </>
      )}
    </Tabs>
  )
}
