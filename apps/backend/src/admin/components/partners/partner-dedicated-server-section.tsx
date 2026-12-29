import { Badge, Container, Heading, Text } from "@medusajs/ui"
import type { ReactNode } from "react"

import { useDedicatedServer } from "../../hooks/api/dedicated-server"

const STATE = {
  ready: ["green", "Ready"],
  needs_you: ["orange", "Needs partner"],
  needs_jyt: ["blue", "Needs JYT"],
  not_checked: ["grey", "Not checked"],
} as const
const SHOP = {
  jyt: ["orange", "Ready, not switched on", "The shop's address still opens on JYT."],
  dedicated: ["green", "On their server", "The shop's address opens on their server."],
  both: ["orange", "Partly switched on", "Some of the shop's addresses open on their server, the others on JYT."],
} as const
const UPDATE = {
  up_to_date: ["green", "Up to date"],
  update_available: ["orange", "Update available"],
  not_known: ["grey", "Not known"],
} as const

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null

const Row = ({ label, detail, badge }: { label: string; detail?: ReactNode; badge: ReactNode }) => (
  <div className="flex items-start justify-between gap-x-4 px-6 py-3">
    <div className="min-w-0">
      <Text size="small" weight="plus">
        {label}
      </Text>
      {detail ? (
        <Text size="small" className="text-ui-fg-subtle">
          {detail}
        </Text>
      ) : null}
    </div>
    <div className="shrink-0">{badge}</div>
  </div>
)

/**
 * The partner's dedicated server, in the partner's own words, so staff and
 * partner talk about the same screen. Nothing at all for a shop on JYT.
 */
export const PartnerDedicatedServerSection = ({ partnerId }: { partnerId: string }) => {
  const { data, isError } = useDedicatedServer(partnerId)
  if (isError) {
    return (
      <Container className="p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Dedicated server</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Could not read its status.
          </Text>
        </div>
      </Container>
    )
  }
  if (!data || data.plan !== "dedicated") return null
  const { server, checklist } = data
  const [shopColor, shopLabel, shopDetail] = SHOP[server.shop_on]
  const [updateColor, updateLabel] = UPDATE[server.update]
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Dedicated server</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {checklist.filter((i) => i.state === "ready").length} of {checklist.length} ready to make on JYT
        </Text>
      </div>
      <Row
        label="Server"
        detail={server.last_heard_at ? `Last heard from ${when(server.last_heard_at)}` : "Never heard from"}
        badge={
          <Badge size="2xsmall" color={server.answering ? "green" : "red"}>
            {server.answering ? "Answering" : "Not answering"}
          </Badge>
        }
      />
      <Row
        label="Shop"
        detail={shopDetail}
        badge={
          <Badge size="2xsmall" color={shopColor}>
            {server.shop_on === "jyt" && !server.answering ? "Not switched on" : shopLabel}
          </Badge>
        }
      />
      <Row
        label="Version"
        detail={
          server.version
            ? [when(server.version.built_at), server.version.commit].filter(Boolean).join(" · ")
            : server.latest
              ? `Newest ready: ${[when(server.latest.built_at), server.latest.commit].filter(Boolean).join(" · ")}`
              : null
        }
        badge={
          <Badge size="2xsmall" color={updateColor}>
            {updateLabel}
          </Badge>
        }
      />
      {checklist.map((item) => {
        const [color, label] = STATE[item.state]
        return (
          <Row
            key={item.key}
            label={item.title}
            detail={item.at && item.state !== "ready" ? `${item.detail} Last: ${when(item.at)}` : item.detail}
            badge={
              <Badge size="2xsmall" color={color}>
                {label}
              </Badge>
            }
          />
        )
      })}
    </Container>
  )
}
