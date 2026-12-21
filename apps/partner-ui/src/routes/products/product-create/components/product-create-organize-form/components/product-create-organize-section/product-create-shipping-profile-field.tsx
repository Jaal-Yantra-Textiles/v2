import { Badge, Label, Skeleton, Text } from "@medusajs/ui"
import { useEffect } from "react"
import { UseFormReturn } from "react-hook-form"

import { useNewProductShippingProfile } from "../../../../../../../hooks/api/shipping-profiles"
import { ProductCreateSchemaType } from "../../../../types"

type Props = {
  form: UseFormReturn<ProductCreateSchemaType>
}

/**
 * The shipping profile, pre-selected and shown rather than picked.
 *
 * The server decides it when the product is saved (#1983): a partner product
 * goes on the partner shipping profile, because that is the profile every
 * partner shipping option sits on. A product on any other profile could not be
 * checked out with those options. A dropdown here would offer a choice the
 * server ignores, so the form shows the answer instead.
 */
export const ProductCreateShippingProfileField = ({ form }: Props) => {
  const { profile, isPending, isError } = useNewProductShippingProfile()

  useEffect(() => {
    if (profile?.id && form.getValues("shipping_profile_id") !== profile.id) {
      form.setValue("shipping_profile_id", profile.id)
    }
  }, [profile?.id, form])

  return (
    <div className="flex flex-col gap-y-2" data-testid="create-shipping-profile">
      <div className="flex items-center gap-x-2">
        <Label weight="plus">Shipping profile</Label>
        <Badge size="2xsmall" color="grey">
          Set for you
        </Badge>
      </div>
      <div className="bg-ui-bg-component shadow-elevation-card-rest rounded-lg px-4 py-3">
        {isPending ? (
          <Skeleton className="h-5 w-48" />
        ) : (
          <ShippingProfileText profile={profile} isError={isError} />
        )}
      </div>
    </div>
  )
}

const ShippingProfileText = ({
  profile,
  isError,
}: {
  profile: ReturnType<typeof useNewProductShippingProfile>["profile"]
  isError: boolean
}) => {
  if (isError || !profile) {
    return (
      <Text size="small" className="text-ui-fg-subtle">
        We could not load your shipping profile just now. You can still save:
        the product is put on the right profile when it is created.
      </Text>
    )
  }

  if (profile.side === "house") {
    return (
      <div className="flex flex-col gap-y-1">
        <Text size="small" weight="plus">
          Shipped by Jaal Yantra
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          Your products sell on the main store, so they use our shipping.
        </Text>
      </div>
    )
  }

  if (!profile.id) {
    return (
      <div className="flex flex-col gap-y-1">
        <Text size="small" weight="plus">
          Partner Shipping Profile
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          You do not have a shipping profile yet. It is made for you when you
          save this product. Nothing to choose here.
        </Text>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-y-1">
      <Text size="small" weight="plus">
        {profile.name ?? "Partner Shipping Profile"}
      </Text>
      <Text size="small" className="text-ui-fg-subtle">
        Every new product uses this profile, so your shipping options work for
        it at checkout.
      </Text>
    </div>
  )
}
