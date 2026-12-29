import { zodResolver } from "@hookform/resolvers/zod"
import { z as zod } from "@medusajs/framework/zod"
import { Alert, Button, Heading, Input, Label, Select, toast } from "@medusajs/ui"
import type { TFunction } from "i18next"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../../../../components/common/form"
import { FormSkeleton } from "../../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../../components/modals"
import { KeyboundForm } from "../../../../components/utilities/keybound-form"
import { useDeliveryAddresses, useSaveDeliveryAddress, type DeliveryAddress } from "../../../../hooks/api/dedicated"

const P = "partner.dedicated.deliveryAddress"

/** The same rules JYT applies (backend lib/partner-delivery-address.ts). */
export const deliveryAddressSchema = (t: TFunction) =>
  zod.object({
    address_1: zod.string().trim().min(3, t(`${P}.errors.street`)).max(200),
    address_2: zod.string().trim().max(200),
    city: zod.string().trim().min(2, t(`${P}.errors.city`)).max(80),
    province: zod.string().trim().min(2, t(`${P}.errors.state`)).max(80),
    postal_code: zod.string().refine((v) => /^[1-9]\d{5}$/.test(v.replace(/\s/g, "")), t(`${P}.errors.pin`)),
    phone: zod
      .string()
      .refine((v) => /^(?:91|0)?[6-9]\d{9}$/.test(v.replace(/\D/g, "")), t(`${P}.errors.phone`)),
  })
type Fields = zod.infer<ReturnType<typeof deliveryAddressSchema>>

const DeliveryAddressForm = ({ current }: { current?: DeliveryAddress }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useSaveDeliveryAddress(current?.id)
  const locked = current?.locked ?? null

  const form = useForm<Fields>({
    defaultValues: {
      address_1: current?.address.address_1 ?? "",
      address_2: current?.address.address_2 ?? "",
      city: current?.address.city ?? "",
      province: current?.address.province ?? "",
      postal_code: current?.address.postal_code ?? "",
      phone: current?.address.phone ?? "",
    },
    resolver: zodResolver(deliveryAddressSchema(t)),
  })

  const handleSubmit = form.handleSubmit(async (values) => {
    await mutateAsync(
      { ...values, address_2: values.address_2 || null },
      {
        onSuccess: () => {
          toast.success(t(`${P}.saved`))
          handleSuccess()
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    ).catch(() => undefined)
  })

  const field = (name: keyof Fields, label: string, props: Record<string, unknown> = {}) => (
    <Form.Field
      control={form.control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label optional={name === "address_2"}>{label}</Form.Label>
          <Form.Control>
            <Input size="small" {...props} {...field} disabled={!!locked} />
          </Form.Control>
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          {locked ? <Alert variant="warning">{t(`${P}.locked.${locked}`)}</Alert> : null}
          {field("address_1", t("fields.address"), { autoComplete: "address-line1" })}
          {field("address_2", t("fields.address2"), { autoComplete: "address-line2" })}
          {field("city", t("fields.city"), { autoComplete: "address-level2" })}
          {field("province", t("fields.state"), { autoComplete: "address-level1" })}
          {field("postal_code", t(`${P}.pin`), { autoComplete: "postal-code", inputMode: "numeric" })}
          {field("phone", t(`${P}.phone`), { autoComplete: "tel", type: "tel" })}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending} disabled={!!locked}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}

/** Settings > Dedicated server > Delivery address: where makers send finished pieces. */
export const DeliveryAddressDrawer = () => {
  const { t } = useTranslation()
  const { data, isPending, isError } = useDeliveryAddresses()
  const [picked, setPicked] = useState<string>()

  const all = data?.delivery_addresses ?? []
  // The one that needs work first.
  const current = all.find((a) => a.id === picked) ?? all.find((a) => !a.complete) ?? all[0]

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t(`${P}.title`)}</Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {isPending ? (
        <RouteDrawer.Body>
          <FormSkeleton fields={6} className="" />
        </RouteDrawer.Body>
      ) : isError ? (
        <RouteDrawer.Body>
          <Alert variant="error">{t(`${P}.loadFailed`)}</Alert>
        </RouteDrawer.Body>
      ) : (
        <>
          {all.length > 1 ? (
            <div className="flex flex-col gap-y-2 px-6 pt-4">
              <Label size="small" weight="plus" htmlFor="delivery-address-which">
                {t(`${P}.which`)}
              </Label>
              <Select size="small" value={current?.id} onValueChange={setPicked}>
                <Select.Trigger id="delivery-address-which">
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  {all.map((a) => (
                    <Select.Item key={a.id} value={a.id}>
                      {[a.name, a.address.city].filter(Boolean).join(" · ") || a.id}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
          ) : null}
          <DeliveryAddressForm key={current?.id ?? "new"} current={current} />
        </>
      )}
    </RouteDrawer>
  )
}
