import { XCircle } from "@medusajs/icons"
import {
  Badge,
  Container,
  Copy,
  createDataTableColumnHelper,
  Heading,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

import { DataTable } from "../../../components/data-table"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useDisconnectPartnerConnectedApp,
  usePartnerConnectedApps,
  type PartnerConnectedApp,
} from "../../../hooks/api/partner-connected-apps"
import { backendUrl } from "../../../lib/client/client"

/**
 * #2937 — Settings → Connected apps: the AI apps (ChatGPT, Claude, …) this
 * partner has connected to their JYT account, and a way to disconnect one.
 * A disconnected app stops working on its next request.
 *
 * The connection itself is made from the AI app: the partner pastes the
 * address shown here into the app, signs in on a JYT page and presses Allow.
 */

const connectorUrl = () => {
  // A relative backend ("/") means the API is served from this same address.
  const base = /^https?:\/\//.test(backendUrl) ? backendUrl : window.location.origin
  return `${String(base).replace(/\/+$/, "")}/mcp/partner`
}

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "-"

/** Connected / Disconnected / Expired (not used for so long it must sign in again). */
const statusOf = (app: PartnerConnectedApp): "connected" | "disconnected" | "expired" => {
  if (app.revoked_at) return "disconnected"
  if (app.refresh_expires_at && new Date(app.refresh_expires_at).getTime() < Date.now()) return "expired"
  return "connected"
}

const StatusBadge = ({ app }: { app: PartnerConnectedApp }) => {
  const { t } = useTranslation()
  const status = statusOf(app)
  if (status === "connected") {
    return (
      <Badge color="green" size="2xsmall">
        {t("partner.connectedApps.status.connected", "Connected")}
      </Badge>
    )
  }
  return (
    <Badge color="grey" size="2xsmall">
      {status === "expired"
        ? t("partner.connectedApps.status.expired", "Expired")
        : t("partner.connectedApps.status.disconnected", "Disconnected")}
    </Badge>
  )
}

const columnHelper = createDataTableColumnHelper<PartnerConnectedApp>()

const useColumns = (onDisconnect: (app: PartnerConnectedApp) => void) => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      columnHelper.display({
        id: "app",
        header: t("partner.connectedApps.columns.app", "App"),
        cell: ({ row }) => (
          <div className="flex flex-col py-2">
            <Text size="small" weight="plus" className="text-ui-fg-base">
              {row.original.client_name || t("partner.connectedApps.unnamed", "Unnamed app")}
            </Text>
            {row.original.connected_by ? (
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.connectedApps.connectedBy", "Connected by {{email}}", {
                  email: row.original.connected_by,
                })}
              </Text>
            ) : null}
          </div>
        ),
      }),
      columnHelper.display({
        id: "status",
        header: t("partner.connectedApps.columns.status", "Status"),
        cell: ({ row }) => <StatusBadge app={row.original} />,
      }),
      columnHelper.display({
        id: "connected_on",
        header: t("partner.connectedApps.columns.connectedOn", "Connected on"),
        cell: ({ row }) => day(row.original.created_at),
      }),
      columnHelper.display({
        id: "last_used",
        header: t("partner.connectedApps.columns.lastUsed", "Last used"),
        cell: ({ row }) => day(row.original.last_used_at),
      }),
      columnHelper.action({
        actions: (ctx) => {
          const app = ctx.row.original
          // Nothing left to do for one that is already off.
          if (statusOf(app) !== "connected") return []
          return [
            [
              {
                icon: <XCircle />,
                label: t("partner.connectedApps.actions.disconnect", "Disconnect"),
                onClick: () => onDisconnect(app),
              },
            ],
          ]
        },
      }),
    ],
    [onDisconnect, t]
  )
}

export const SettingsConnectedApps = () => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { data, isPending } = usePartnerConnectedApps()
  const disconnect = useDisconnectPartnerConnectedApp()
  const { mutateAsync } = disconnect

  const onDisconnect = useCallback(
    async (app: PartnerConnectedApp) => {
      const name = app.client_name || t("partner.connectedApps.unnamed", "Unnamed app")
      const confirmed = await prompt({
        title: t("partner.connectedApps.disconnect.title", "Disconnect {{name}}?", { name }),
        description: t(
          "partner.connectedApps.disconnect.description",
          "{{name}} will stop working with your JYT account straight away. You can connect it again later.",
          { name }
        ),
        confirmText: t("partner.connectedApps.actions.disconnect", "Disconnect"),
        cancelText: t("actions.cancel"),
      })
      if (!confirmed) return
      try {
        await mutateAsync(app.id)
        toast.success(t("partner.connectedApps.toast.disconnected", "{{name}} is disconnected.", { name }))
      } catch (e: any) {
        toast.error(
          e?.message || t("partner.connectedApps.toast.failed", "Could not disconnect. Please try again.")
        )
      }
    },
    [mutateAsync, prompt, t]
  )

  const columns = useColumns(onDisconnect)
  const rows = data ?? []
  const url = connectorUrl()

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0" data-testid="connected-apps-how">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.connectedApps.how.heading", "Connect an AI app")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              "partner.connectedApps.how.intro",
              "Use JYT from ChatGPT or Claude: ask about your orders, designs and production runs in plain words."
            )}
          </Text>
        </div>
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <div className="flex items-center gap-x-2">
            <code
              className="bg-ui-bg-subtle text-ui-fg-base txt-compact-small rounded-md border px-2 py-1"
              data-testid="connected-apps-url"
            >
              {url}
            </code>
            <Copy content={url} />
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              "partner.connectedApps.how.steps",
              "In ChatGPT or Claude, add a custom connector and paste this address. A JYT page opens: sign in and press Allow. Anything that changes your data still asks you to confirm first."
            )}
          </Text>
        </div>
      </Container>
      <Container className="divide-y p-0">
        <DataTable
          data={rows}
          columns={columns}
          rowCount={rows.length}
          getRowId={(row) => row.id}
          enablePagination={false}
          enableSearch={false}
          heading={t("partner.connectedApps.heading", "Connected apps")}
          subHeading={t(
            "partner.connectedApps.subHeading",
            "Apps that can use your JYT account. Disconnect one and it stops working straight away."
          )}
          isLoading={isPending}
          emptyState={{
            empty: {
              heading: t("partner.connectedApps.empty.heading", "No apps connected"),
              description: t(
                "partner.connectedApps.empty.description",
                "An app shows here once you connect it."
              ),
            },
          }}
        />
      </Container>
    </SingleColumnPage>
  )
}
