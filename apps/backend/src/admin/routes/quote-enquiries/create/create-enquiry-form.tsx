import { Button, Heading, Input, Text, Textarea, toast } from "@medusajs/ui"
import { Resolver, useForm, useWatch } from "react-hook-form"

import { Form } from "../../../components/common/form"
import { RouteFocusModal } from "../../../components/modal/route-focus-modal"
import { useRouteModal } from "../../../components/modal/use-route-modal"
import { KeyboundForm } from "../../../components/utilitites/key-bound-form"
import { useCreateQuoteEnquiry } from "../../../hooks/api/quote-enquiries"
import { PartnerCombobox, SinglePartnerCombobox } from "../../quotes/briefs/create/partner-combobox"
import { EnquiryFormValues, toCreateEnquiryBody, validateEnquiryForm, withoutProducer } from "../lib/enquiry-form"

/** Runs the pure validator (unit-tested) as the form's resolver. */
const resolver: Resolver<EnquiryFormValues> = async (values) => {
  const errors = validateEnquiryForm(values)
  const entries = Object.entries(errors)
  if (!entries.length) return { values, errors: {} }
  return {
    values: {},
    errors: Object.fromEntries(entries.map(([k, message]) => [k, { type: "validate", message }])),
  }
}

/**
 * New enquiry (#2856). Nothing is sent to a partner from here beyond what the
 * server does on create; the producer and the invited suppliers see it in the
 * partner app.
 *
 * 🔑 Rendered INSIDE `RouteFocusModal` (page.tsx): `useRouteModal` reads the
 * modal's own context.
 */
export const CreateEnquiryForm = () => {
  const { handleSuccess } = useRouteModal()
  const create = useCreateQuoteEnquiry()

  const form = useForm<EnquiryFormValues>({
    resolver,
    defaultValues: {
      producer: null,
      title: "",
      details: "",
      quantity: "",
      country: "",
      forCustomer: "",
      forCustomerEmail: "",
      forCustomerPhone: "",
      shipAddress: "",
      shipCity: "",
      shipPostcode: "",
      suppliers: [],
    },
  })
  const producer = useWatch({ control: form.control, name: "producer" })

  const handleSubmit = form.handleSubmit((values) =>
    create.mutate(toCreateEnquiryBody(values), {
      onSuccess: ({ enquiry }) => {
        toast.success("Buying request posted")
        handleSuccess(`/quote-enquiries/${enquiry.id}`)
      },
      onError: (e) => toast.error(e.message),
    })
  )

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex h-full flex-col overflow-hidden">
        <RouteFocusModal.Header>
          <RouteFocusModal.Title asChild>
            <span className="sr-only">New buying request</span>
          </RouteFocusModal.Title>
        </RouteFocusModal.Header>

        <RouteFocusModal.Body className="size-full overflow-y-auto">
          <div className="flex flex-col items-center p-16">
            <div className="flex w-full max-w-[720px] flex-col gap-y-8">
              <div>
                <Heading>New buying request</Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  A job for a producer. The suppliers you invite each answer with their own quote, at their own trade
                  prices; the producer compares them and accepts one in their app.
                </Text>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Form.Field
                  control={form.control}
                  name="producer"
                  render={({ field }) => (
                    <Form.Item className="md:col-span-2">
                      <Form.Label>Producer</Form.Label>
                      <Form.Hint>The partner who needs this and will buy it.</Form.Hint>
                      <Form.Control>
                        <SinglePartnerCombobox
                          value={field.value}
                          onChange={(next) => {
                            field.onChange(next)
                            // A producer can't supply itself: drop it if it was already picked.
                            const suppliers = form.getValues("suppliers")
                            const kept = withoutProducer(suppliers, next?.id)
                            if (kept.length !== suppliers.length) form.setValue("suppliers", kept, { shouldDirty: true })
                          }}
                          placeholder="Search the producer"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <Form.Item className="md:col-span-2">
                      <Form.Label>Title</Form.Label>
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
                    <Form.Item className="md:col-span-2">
                      <Form.Label optional>Details</Form.Label>
                      <Form.Hint>Sizes, colours, finish, deadline. Suppliers read this before they quote.</Form.Hint>
                      <Form.Control>
                        <Textarea {...field} rows={5} />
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
                      <Form.Label optional>Quantity</Form.Label>
                      <Form.Control>
                        <Input {...field} type="number" min={1} step={1} />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="country"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Ships to (country)</Form.Label>
                      <Form.Control>
                        <Input {...field} maxLength={2} placeholder="in" />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="forCustomer"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>For their customer</Form.Label>
                      <Form.Hint>When the producer is buying for its own customer.</Form.Hint>
                      <Form.Control>
                        <Input {...field} placeholder="Richa" />
                      </Form.Control>
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="forCustomerEmail"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Customer's email</Form.Label>
                      <Form.Hint>
                        Filled in: each supplier's quote goes to the customer, who pays the supplier directly. Blank: quotes
                        go to the producer.
                      </Form.Hint>
                      <Form.Control>
                        <Input {...field} type="email" placeholder="richa@example.com" />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="forCustomerPhone"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Customer's phone</Form.Label>
                      <Form.Control>
                        <Input {...field} placeholder="98450 00000" />
                      </Form.Control>
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="shipAddress"
                  render={({ field }) => (
                    <Form.Item className="md:col-span-2">
                      <Form.Label optional>Ships to (street address)</Form.Label>
                      <Form.Control>
                        <Input {...field} placeholder="12 MG Road" />
                      </Form.Control>
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="shipCity"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Ships to (city)</Form.Label>
                      <Form.Control>
                        <Input {...field} placeholder="Bengaluru" />
                      </Form.Control>
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="shipPostcode"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Ships to (postcode)</Form.Label>
                      <Form.Control>
                        <Input {...field} placeholder="560001" />
                      </Form.Control>
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="suppliers"
                  render={({ field }) => (
                    <Form.Item className="md:col-span-2">
                      <Form.Label>Suppliers</Form.Label>
                      <Form.Hint>At least one. The producer itself can't be picked.</Form.Hint>
                      <Form.Control>
                        <PartnerCombobox
                          value={field.value}
                          onChange={field.onChange}
                          exclude={producer ? [producer.id] : []}
                          placeholder="Search suppliers"
                          showPicked
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>
            </div>
          </div>
        </RouteFocusModal.Body>

        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary" type="button">
                Cancel
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={create.isPending} disabled={create.isPending}>
              Post buying request
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}
