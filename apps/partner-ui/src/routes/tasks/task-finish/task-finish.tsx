import { useState } from "react"
import { Button, Heading, Input, Text, toast } from "@medusajs/ui"
import { useParams } from "react-router-dom"

import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { Skeleton } from "../../../components/common/skeleton"
import { useFinishPartnerAssignedTask, usePartnerAssignedTask } from "../../../hooks/api/partner-assigned-tasks"
import { usePartnerSettings } from "../../../hooks/api/partner-settings"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { taskCostPayload, taskCurrency } from "../../../lib/task-currency"

export const TaskFinish = () => {
  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>Finish Task</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">
          Finish the task
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      <TaskFinishContent />
    </RouteDrawer>
  )
}

const TaskFinishContent = () => {
  const { id } = useParams()
  const { handleSuccess } = useRouteModal()
  const [actualCost, setActualCost] = useState("")

  const { mutateAsync, isPending } = useFinishPartnerAssignedTask(id || "")
  const { task, isLoading: taskLoading } = usePartnerAssignedTask(id || "", { enabled: !!id })
  const { stores, isLoading: storesLoading } = usePartnerStores()
  const { partner, isLoading: partnerLoading } = usePartnerSettings()
  const currency = taskCurrency(task, stores, partner?.currency_code)
  // The task's own currency settles it; the store is only asked when it has none.
  const currencyLoading = taskLoading || (!task?.cost_currency && (storesLoading || partnerLoading))

  const handleFinish = async () => {
    if (!id) {
      return
    }

    const payload = taskCostPayload(actualCost, currency)

    await mutateAsync(payload, {
      onSuccess: () => {
        toast.success("Task finished")
        handleSuccess()
      },
      onError: (e) => {
        toast.error(e.message)
      },
    })
  }

  return (
    <>
      <RouteDrawer.Body className="flex flex-col gap-y-4">
        <Text size="small" className="text-ui-fg-subtle">
          This will mark the task as finished.
        </Text>
        <div className="flex flex-col gap-y-2">
          <Text size="small" weight="plus">
            Actual cost (optional)
          </Text>
          <div className="flex items-center gap-x-2">
            {currencyLoading ? (
              <Skeleton className="h-5 w-8" />
            ) : currency ? (
              <Text size="small" className="text-ui-fg-muted uppercase">
                {currency}
              </Text>
            ) : null}
            <Input
              type="number"
              size="small"
              placeholder="0"
              value={actualCost}
              onChange={(e) => setActualCost(e.target.value)}
            />
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            Recorded on the task and used when you submit it for payment.
          </Text>
        </div>
        {!id && (
          <Text size="small" className="text-ui-fg-subtle">
            Missing task id.
          </Text>
        )}
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex items-center gap-x-2">
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary">
              Cancel
            </Button>
          </RouteDrawer.Close>
          <Button
            size="small"
            isLoading={isPending}
            onClick={handleFinish}
            disabled={!id || currencyLoading}
          >
            Finish
          </Button>
        </div>
      </RouteDrawer.Footer>
    </>
  )
}
