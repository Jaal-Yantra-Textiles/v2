import { useTranslation } from "react-i18next"
import { Heading } from "@medusajs/ui"
import { Navigate, useParams } from "react-router-dom"

import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { usePartnerDesign } from "../../../hooks/api/partner-designs"
import { SizesForm } from "./sizes-form"

/** The sizes of the partner's own design, and what each measures. */
export const DesignSizes = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const { design, isPending, isError, error } = usePartnerDesign(id!)

  if (isError) {
    throw error
  }
  // A maker given the design reads its sizes; only its owner changes them.
  if (design && !design.is_owner) {
    return <Navigate to=".." replace />
  }

  return (
    <RouteFocusModal>
      <RouteFocusModal.Header>
        <RouteFocusModal.Title asChild>
          <Heading className="sr-only">{t("partner.designs.sizesForm.heading")}</Heading>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">{t("partner.designs.sizesForm.text")}</RouteFocusModal.Description>
      </RouteFocusModal.Header>
      {isPending || !design ? <FormSkeleton fields={5} /> : <SizesForm key={design.id} design={design} />}
    </RouteFocusModal>
  )
}
