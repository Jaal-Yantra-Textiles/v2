import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@medusajs/framework/zod"
import { Button, Heading, Input, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Form } from "../../../../../components/common/form"
import { RouteFocusModal, useRouteModal } from "../../../../../components/modals"
import { RunStepsPicker } from "../../../../../components/work-orders/run-steps-picker"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useCreatePartnerProductionRun } from "../../../../../hooks/api/partner-production-runs"
import { stepsPayload } from "../../../../../lib/run-steps"

/**
 * A production run the partner makes THEMSELVES. #2753 (founder 2026-12-05):
 * the "outsourced" choice is retired — another maker makes a design through
 * maker estimates (ask makers → accept → deposit), which the form points to.
 */
const RunCreateSchema = z.object({
  quantity: z.coerce.number().int().positive().optional(),
  run_type: z.enum(["production", "sample"]).optional(),
})
type RunCreateSchema = z.infer<typeof RunCreateSchema>

type Props = { designId: string }

export const RunCreateForm = ({ designId }: Props) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const form = useForm<RunCreateSchema>({
    defaultValues: {
      quantity: 1,
      run_type: "production",
    },
    resolver: zodResolver(RunCreateSchema),
  })

  /** Null: untouched, so the server gives the run its usual steps. */
  const [steps, setSteps] = useState<string[] | null>(null)
  const { mutateAsync, isPending } = useCreatePartnerProductionRun(designId)

  const handleSubmit = form.handleSubmit(async (data) => {
    await mutateAsync(
      {
        quantity: data.quantity,
        run_type: data.run_type,
        execution_mode: "in_house",
        ...stepsPayload(steps),
      },
      {
        onSuccess: ({ steps_error }) => {
          if (steps_error) toast.warning(t("partner.designs.runCreate.stepsFailed"))
          else toast.success(t("partner.designs.runCreate.started"))
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm
        className="flex h-full flex-col overflow-hidden"
        onSubmit={handleSubmit}
      >
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
          <div className="flex w-full max-w-[640px] flex-col gap-y-8 px-2 py-16">
            <div className="flex flex-col gap-y-1">
              <Heading>{t("partner.designs.runCreate.heading")}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.designs.runCreate.subtitle")}
              </Text>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Form.Field
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{t("partner.designs.runCreate.quantity")}</Form.Label>
                    <Form.Control>
                      <Input
                        type="number"
                        min={1}
                        value={field.value ?? ""}
                        onChange={field.onChange}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="run_type"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>{t("partner.designs.runCreate.runType")}</Form.Label>
                    <Form.Control>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <Select.Trigger>
                          <Select.Value placeholder={t("general.select")} />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="production">
                            {t("partner.designs.runCreate.production")}
                          </Select.Item>
                          <Select.Item value="sample">
                            {t("partner.designs.runCreate.sample")}
                          </Select.Item>
                        </Select.Content>
                      </Select>
                    </Form.Control>
                  </Form.Item>
                )}
              />
            </div>

            {/* The server's defaults for a partner's own run are the stitching ones. */}
            <RunStepsPicker technique="stitching" value={steps} onChange={setSteps} />

            <div className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-lg px-4 py-3">
              <Text size="small" weight="plus">Want another maker to make it?</Text>
              <Text size="small" className="text-ui-fg-subtle">
                Ask makers for estimates instead. You pay a deposit through JYT once you accept one, and the maker gets
                the job at their price.
              </Text>
              <Link to={`/designs/${designId}/estimate-request`} className="text-ui-fg-interactive txt-compact-small-plus">
                Ask makers
              </Link>
            </div>
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              {t("partner.designs.runCreate.createOrder")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}