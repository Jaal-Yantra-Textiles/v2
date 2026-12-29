import { Badge, Button, Drawer, Heading, Text } from "@medusajs/ui"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { ServerBuild, ServerStatus } from "../../../hooks/api/dedicated"
import { useDate } from "../../../hooks/use-date"
import { StatusRow } from "./status-row"

type Server = NonNullable<ServerStatus["server"]>

const UPDATE_COLOR = { up_to_date: "green", update_available: "orange", not_known: "grey" } as const

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-y-0.5">
    <Text size="small" weight="plus">
      {label}
    </Text>
    <Text size="small" className="text-ui-fg-subtle">
      {children}
    </Text>
  </div>
)

/** Dates and the short build id: for a person on the phone with JYT, so one tap away. */
const VersionDetails = ({ server }: { server: Server }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const build = (b: ServerBuild | null) =>
    !b
      ? t("partner.dedicated.server.versionUnknown")
      : b.built_at
        ? t("partner.dedicated.details.build", { date: getFullDate({ date: b.built_at, includeTime: true }), commit: b.commit })
        : b.commit
  return (
    <Drawer>
      <Drawer.Trigger asChild>
        <Button size="small" variant="secondary">
          {t("partner.dedicated.server.details")}
        </Button>
      </Drawer.Trigger>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title asChild>
            <Heading>{t("partner.dedicated.details.heading")}</Heading>
          </Drawer.Title>
          <Drawer.Description asChild>
            <Text size="small" className="text-ui-fg-subtle">
              {t(`partner.dedicated.details.note.${server.update}`)}
            </Text>
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Line label={t("partner.dedicated.details.running")}>{build(server.version)}</Line>
          <Line label={t("partner.dedicated.details.latest")}>{build(server.latest)}</Line>
          <Line label={t("partner.dedicated.details.lastHeard")}>
            {server.last_heard_at
              ? getFullDate({ date: server.last_heard_at, includeTime: true })
              : t("partner.dedicated.details.never")}
          </Line>
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

export const ServerRows = ({ server }: { server: Server }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const { version, last_update: last } = server
  const lastNight = !!last && Date.parse(server.checked_at) - Date.parse(last.at) < 24 * 60 * 60 * 1000
  // "Ready" is only said of a server that answers.
  const shopBadge = server.shop_on === "jyt" && !server.answering ? "jytDown" : server.shop_on
  return (
    <>
      <StatusRow
        testId="dedicated-answering"
        label={t("partner.dedicated.server.status")}
        badge={
          <Badge color={server.answering ? "green" : "red"} size="2xsmall">
            {server.answering ? t("partner.dedicated.server.answering") : t("partner.dedicated.server.notAnswering")}
          </Badge>
        }
      />
      <StatusRow
        testId="dedicated-shop"
        label={t("partner.dedicated.server.shop")}
        detail={t(`partner.dedicated.server.shopOn.${server.shop_on}`)}
        badge={
          <Badge color={server.shop_on === "dedicated" ? "green" : "orange"} size="2xsmall">
            {t(`partner.dedicated.server.shopBadge.${shopBadge}`)}
          </Badge>
        }
      />
      <StatusRow
        testId="dedicated-version"
        label={t("partner.dedicated.server.version")}
        detail={
          !version
            ? t("partner.dedicated.server.versionUnknown")
            : version.built_at
              ? t("partner.dedicated.server.versionValue", { date: getFullDate({ date: version.built_at }) })
              : t("partner.dedicated.server.versionNoDate", { commit: version.commit })
        }
        badge={
          server.update === "not_known" ? null : (
            <Badge color={UPDATE_COLOR[server.update]} size="2xsmall">
              {t(`partner.dedicated.server.update.${server.update}`)}
            </Badge>
          )
        }
        action={<VersionDetails server={server} />}
      />
      {last && (
        <StatusRow
          testId="dedicated-last-update"
          label={t("partner.dedicated.server.lastUpdate")}
          detail={
            last.result === "updated"
              ? lastNight
                ? t("partner.dedicated.server.updatedLastNight")
                : t("partner.dedicated.server.updatedOn", { date: getFullDate({ date: last.at }) })
              : t(`partner.dedicated.server.updateFailed.${last.result}`, { date: getFullDate({ date: last.at }) })
          }
          badge={
            <Badge color={last.result === "updated" ? "green" : last.result === "down" ? "red" : "orange"} size="2xsmall">
              {t(`partner.dedicated.server.updateBadge.${last.result === "updated" ? "updated" : "failed"}`)}
            </Badge>
          }
        />
      )}
    </>
  )
}
