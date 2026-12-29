import { ComponentProps } from "react"
import { useParams } from "react-router-dom"

import { FocusModalSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { useProductVariant } from "../../../hooks/api/products"
import { EditProductVariantMediaForm } from "./components/edit-product-variant-media-form"

export const ProductVariantMedia = () => {
  const { id, variant_id } = useParams()

  const { variant, isFetching, isError, error } = useProductVariant(
    id!,
    variant_id!,
    {
      fields: "*product,*product.images,*images,+images.variants.id",
    }
  )

  const ready = !isFetching && variant

  if (isError) {
    throw error
  }

  return (
    <RouteFocusModal>
      {isFetching && <FocusModalSkeleton />}
      {ready && (
        <EditProductVariantMediaForm variant={variant as ComponentProps<typeof EditProductVariantMediaForm>["variant"]} />
      )}
    </RouteFocusModal>
  )
}
