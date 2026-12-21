import { UseFormReturn } from "react-hook-form"

import { ProductCreateSchemaType } from "../../types"
import { ProductCreateVariantsSection } from "../product-create-details-form/components/product-create-details-variant-section"

type Props = {
  form: UseFormReturn<ProductCreateSchemaType>
}

/**
 * Its own step: options (shared and the partner's own) and the variants they
 * make. It used to sit at the foot of Details, below the photos, where it was
 * easy to miss on a long page.
 */
export const ProductCreateOptionsForm = ({ form }: Props) => {
  return (
    <div className="flex flex-col items-center p-16">
      <div className="flex w-full max-w-[720px] flex-col gap-y-8">
        <ProductCreateVariantsSection form={form} />
      </div>
    </div>
  )
}
