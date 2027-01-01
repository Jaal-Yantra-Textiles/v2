import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Container, Heading, Select, Skeleton, Text } from "@medusajs/ui"
import { Eye } from "@medusajs/icons"
import { useMemo, useState } from "react"

import { AccessNotice } from "../../../components/access/access-notice"
import { useAccessChanges, useAccessWatchReport, type AccessChangeRow, type AccessWatchRow } from "../../../hooks/api/access"

/**
 * Settings → Watch report. What each person's trial role would have refused,
 * what the two locks did refuse, and who changed which role.
 */

const changeLine = (c: AccessChangeRow): string => {
  if (c.action === "role_created") return `made the role "${c.role_name ?? ""}"`
  if (c.action === "role_updated") return `changed the role "${c.role_name ?? ""}"`
  if (c.action === "role_deleted") return `deleted the role "${c.role_name ?? ""}"`
  if (c.action === "trial_set") {
    return c.trial_after ? `set ${c.person}'s trial role to "${c.trial_after}"` : `ended ${c.person}'s trial of "${c.trial_before ?? ""}"`
  }
  return `changed ${c.person}'s role from "${c.role_before ?? "no role"}" to "${c.role_after ?? "no role"}"`
}

const WatchPage = () => {
  const [days, setDays] = useState(7)
  const report = useAccessWatchReport(days)
  const changes = useAccessChanges()

  const byPerson = useMemo(() => {
    const groups = new Map<string, { person: string; role: string | null; rows: AccessWatchRow[]; total: number }>()
    for (const row of report.data?.rows ?? []) {
      const g = groups.get(row.subject_id) ?? { person: row.person, role: null, rows: [], total: 0 }
      g.rows.push(row)
      g.total += row.count
      if (!row.blocked && row.role_name) g.role = row.role_name
      groups.set(row.subject_id, g)
    }
    return [...groups.values()].sort((a, b) => b.total - a.total)
  }, [report.data])

  return (
    <div className="flex flex-col gap-y-3">
      <AccessNotice />
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between gap-x-4 px-6 py-4">
          <div>
            <Heading>Watch report</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              What each person's trial role would have refused. Nothing here was stopped unless it says "Refused".
            </Text>
          </div>
          <Select size="small" value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <Select.Trigger className="w-36">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="1">Today</Select.Item>
              <Select.Item value="7">Last 7 days</Select.Item>
              <Select.Item value="30">Last 30 days</Select.Item>
            </Select.Content>
          </Select>
        </div>
        {report.isLoading && (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        )}
        {report.isError && (
          <Text size="small" className="text-ui-fg-error px-6 py-4">
            Could not load the report. Reload the page.
          </Text>
        )}
        {!report.isLoading && !report.isError && byPerson.length === 0 && (
          <Text size="small" className="text-ui-fg-subtle px-6 py-4">
            Nothing recorded in this period. Either nobody has a trial role yet (set one under Team roles), or every trial role covered what its person did.
          </Text>
        )}
        {byPerson.map((g) => (
          <div key={g.person} className="flex flex-col gap-y-2 px-6 py-4">
            <div className="flex items-center gap-x-2">
              <Text size="small" weight="plus">{g.person}</Text>
              {g.role && <Badge size="2xsmall">Trying out: {g.role}</Badge>}
              <Text size="small" className="text-ui-fg-subtle">
                {g.total === 1 ? "1 time" : `${g.total} times`}
              </Text>
            </div>
            <div className="flex flex-col">
              {g.rows.map((r, i) => (
                <div key={`${r.route}-${r.method}-${r.day}-${i}`} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
                  <Text size="small" className="min-w-0 truncate">
                    <span className="text-ui-fg-subtle">{r.day}</span> · {r.area_label} ({r.level_needed === "full_access" ? "Full access" : r.level_needed}) ·{" "}
                    <span className="font-mono text-xs">{r.method} {r.route}</span>
                  </Text>
                  <div className="flex items-center gap-x-2">
                    <Text size="small" className="text-ui-fg-subtle">×{r.count}</Text>
                    <Badge size="2xsmall" color={r.blocked ? "red" : "grey"}>{r.blocked ? "Refused" : "Would be refused"}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Container>

      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Role changes</Heading>
          <Text size="small" className="text-ui-fg-subtle">Who changed which role, newest first.</Text>
        </div>
        {changes.isLoading && (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        )}
        {(changes.data?.changes ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-x-4 px-6 py-2">
            <Text size="small">
              <span className="font-medium">{c.by}</span> {changeLine(c)}
            </Text>
            <Text size="small" className="text-ui-fg-subtle shrink-0">{new Date(c.at).toLocaleString()}</Text>
          </div>
        ))}
        {!changes.isLoading && (changes.data?.changes ?? []).length === 0 && (
          <Text size="small" className="text-ui-fg-subtle px-6 py-4">No changes yet.</Text>
        )}
      </Container>
    </div>
  )
}

export default WatchPage

export const config = defineRouteConfig({
  label: "Roles watch report",
  icon: Eye,
})

export const handle = {
  breadcrumb: () => "Roles watch report",
}
