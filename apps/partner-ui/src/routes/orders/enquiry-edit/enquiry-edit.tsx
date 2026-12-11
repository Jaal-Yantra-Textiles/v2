import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@medusajs/framework/zod"
import { Button, Heading, Input, Text, Textarea, toast } from "@medusajs/ui"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { Form } from "../../../components/common/form"
import { Skeleton } from "../../../components/common/skeleton"
import { CountrySelect } from "../../../components/inputs/country-select"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import {
  PartnerEnquiry,
  usePartnerEnquiry,
  useUpdatePartnerEnquiry,
} from "../../../hooks/api/partner-enquiries"

/**
 * Edit the ask (#2856). Buyer only, and only while the enquiry is open — the
 * server refuses otherwise, and the detail page hides the button.
 */
export const EnquiryEdit = () => {
  const { t } = useTranslation()
  const { enquiryId = "" } = useParams()
  const { enquiry, role, isPending, isError, error } =
    usePartnerEnquiry(enquiryId)

  if (isError) throw error

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <Heading>{t("enquiries.edit.title", "Edit buying request")}</Heading>
      </RouteDrawer.Header>
      {isPending && (
        <div className="space-y-4 p-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          ))}
        </div>
      )}
      {enquiry && (role !== "buyer" || enquiry.status !== "open") ? (
        <RouteDrawer.Body>
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              "enquiries.edit.closed",
              "Only an open buying request you asked for can be edited."
            )}
          </Text>
        </RouteDrawer.Body>
      ) : enquiry ? (
        <EditEnquiryForm enquiry={enquiry} />
      ) : null}
    </RouteDrawer>
  )
}

const EditEnquirySchema = z.object({
  title: z.string().trim().min(1, "Give the buying request a title."),
  details: z.string().optional(),
  // Kept as text so a cleared field is "no quantity", never a 0.
  quantity: z
    .string()
    .optional()
    .refine(
      (v) => !v || (/^\d+$/.test(v.trim()) && Number(v) > 0),
      "Enter a whole number above 0, or leave it blank."
    ),
  destination_country_code: z.string().optional(),
})

type EditEnquiryValues = z.infer<typeof EditEnquirySchema>

const EditEnquiryForm = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useUpdatePartnerEnquiry(enquiry.id)

  const form = useForm<EditEnquiryValues>({
    defaultValues: {
      title: enquiry.title ?? "",
      details: enquiry.details ?? "",
      quantity:
        enquiry.quantity === null || enquiry.quantity === undefined
          ? ""
          : String(enquiry.quantity),
      destination_country_code: enquiry.destination_country_code ?? "",
    },
    resolver: zodResolver(EditEnquirySchema),
  })

  const handleSubmit = form.handleSubmit(async (data) => {
    const qty = data.quantity?.trim()
    try {
      await mutateAsync({
        title: data.title.trim(),
        details: data.details?.trim() || null,
        quantity: qty ? Number(qty) : null,
        destination_country_code:
          data.destination_country_code?.toLowerCase() || null,
      })
      toast.success(t("enquiries.edit.success", "Buying request updated."))
      handleSuccess()
    } catch (e) {
      toast.error((e as Error).message)
    }
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex size-full flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex flex-1 flex-col gap-y-4 overflow-auto">
          <Form.Field
            control={form.control}
            name="title"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("fields.title", "Title")}</Form.Label>
                <Form.Control>
                  <Input {...field} placeholder="5 Pashminas" />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="details"
            render={({ field }) => (
              <Form.Item>
                <Form.Label optional>
                  {t("enquiries.fields.details", "Details")}
                </Form.Label>
                <Form.Control>
                  <Textarea
                    {...field}
                    value={field.value ?? ""}
                    rows={5}
                    placeholder="Colours, sizes, fabric, when you need it"
                  />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="quantity"
            render={({ field }) => (
              <Form.Item>
                <Form.Label optional>
                  {t("fields.quantity", "Quantity")}
                </Form.Label>
                <Form.Control>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    inputMode="numeric"
                  />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="destination_country_code"
            render={({ field }) => (
              <Form.Item>
                <Form.Label optional>
                  {t("enquiries.fields.country", "Deliver to (country)")}
                </Form.Label>
                <Form.Control>
                  <CountrySelect {...field} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel", "Cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button
              isLoading={isPending}
              type="submit"
              variant="primary"
              size="small"
            >
              {t("actions.save", "Save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
