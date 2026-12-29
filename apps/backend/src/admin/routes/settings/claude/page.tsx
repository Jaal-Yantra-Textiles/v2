import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Sparkles } from "@medusajs/icons"
import { Badge, Button, Container, Drawer, Heading, Input, Label, Table, Text, toast } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { Link } from "react-router-dom"

import { usd } from "../../../components/partners/partner-ai-assistant-section"
import { TextSkeleton } from "../../../components/table/skeleton"
import { useClaudeOverview, useUpdateClaudeLimits, type ClaudeOverview } from "../../../hooks/api/claude"

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })

/** JYT's Claude credit: what is used this month, by which partners, and the limits. */
const ClaudePage = () => {
  const { data, isPending, isError } = useClaudeOverview()
  const [editing, setEditing] = useState(false)

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex items-start justify-between gap-x-4 px-6 py-4">
          <div>
            <Heading>Claude for partners</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              JYT's monthly Claude credit for the partner assistant.
            </Text>
          </div>
          {data ? <Button size="small" variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => setEditing(true)}>Edit limits</Button> : null}
        </div>
        {isPending ? (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            <TextSkeleton size="small" characters={30} />
            <TextSkeleton size="small" characters={20} />
          </div>
        ) : isError || !data ? (
          <div className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Could not load the usage.</Text></div>
        ) : (
          <>
            {!data.key_saved ? (
              <div className="flex flex-col items-start gap-y-2 px-6 py-4">
                <Text size="small">
                  No key saved. Add one under External Platforms with the provider "Claude" and the role "Partner assistant (Claude)".
                </Text>
                <Button size="small" variant="secondary" asChild>
                  <Link to="/settings/external-platforms">Open External Platforms</Link>
                </Button>
              </div>
            ) : null}
            <Row label="Used this month" value={`${usd(data.used_usd)} of ${usd(data.total_usd)}`} />
            <Row label="Limit per partner" value={usd(data.partner_usd)} />
            <Row label="Renews on" value={day(data.period.end)} />
          </>
        )}
      </Container>
      {data ? (
        <Container className="divide-y p-0">
          <div className="px-6 py-4"><Heading level="h2">Partners</Heading></div>
          {data.partners.length === 0 ? (
            <div className="px-6 py-4">
              <Text size="small" className="text-ui-fg-subtle">Nobody has it yet. Switch it on from a partner's page.</Text>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.HeaderCell>Partner</Table.HeaderCell>
                    <Table.HeaderCell>Claude</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">Questions</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">Used</Table.HeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {data.partners.map((p) => (
                    <Table.Row key={p.id}>
                      <Table.Cell><Link to={`/partners/${p.id}`} className="text-ui-fg-interactive">{p.name}</Link></Table.Cell>
                      <Table.Cell>
                        <Badge size="2xsmall" color={!p.enabled ? "grey" : p.problem ? "red" : "green"}>
                          {!p.enabled ? "Off" : p.problem ? "Problem" : "On"}
                        </Badge>
                      </Table.Cell>
                      <Table.Cell className="text-right">{p.questions}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-right">{usd(p.cost_usd)} of {usd(p.limit_usd)}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          )}
        </Container>
      ) : null}
      {data ? (
        <Drawer open={editing} onOpenChange={setEditing}>
          <Drawer.Content>
            <Drawer.Header>
              <Drawer.Title>Limits</Drawer.Title>
              <Drawer.Description>At a limit the standard model answers. Staff are told at 80%.</Drawer.Description>
            </Drawer.Header>
            {editing ? <LimitsForm data={data} onDone={() => setEditing(false)} /> : null}
          </Drawer.Content>
        </Drawer>
      ) : null}
    </div>
  )
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="grid grid-cols-2 px-6 py-4">
    <Text size="small" weight="plus" className="text-ui-fg-subtle">{label}</Text>
    <Text size="small">{value}</Text>
  </div>
)

const LimitsForm = ({ data, onDone }: { data: ClaudeOverview; onDone: () => void }) => {
  const update = useUpdateClaudeLimits()
  const [total, setTotal] = useState(String(data.total_usd))
  const [partner, setPartner] = useState(String(data.partner_usd))
  const [resetDay, setResetDay] = useState(String(data.reset_day))

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await update.mutateAsync({ total_usd: Number(total), partner_usd: Number(partner), reset_day: Number(resetDay) })
      toast.success("Limits saved")
      onDone()
    } catch (err: any) {
      toast.error("Could not save", { description: err?.message })
    }
  }

  return (
    <form className="flex flex-1 flex-col overflow-hidden" onSubmit={onSubmit}>
      <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="claude-total" size="small" weight="plus">All partners together, USD a month</Label>
          <Input id="claude-total" type="number" required min={0} max={2000} step="0.01" value={total} onChange={(e) => setTotal(e.target.value)} />
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="claude-partner" size="small" weight="plus">Each partner, USD a month</Label>
          <Input id="claude-partner" type="number" required min={0} max={2000} step="0.01" value={partner} onChange={(e) => setPartner(e.target.value)} />
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="claude-day" size="small" weight="plus">Day the credit renews</Label>
          <Input id="claude-day" type="number" required min={1} max={31} step={1} value={resetDay} onChange={(e) => setResetDay(e.target.value)} />
          <Text size="xsmall" className="text-ui-fg-subtle">The billing day of your Claude subscription.</Text>
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild><Button type="button" size="small" variant="secondary">Cancel</Button></Drawer.Close>
        <Button type="submit" size="small" isLoading={update.isPending}>Save</Button>
      </Drawer.Footer>
    </form>
  )
}

export default ClaudePage

export const config = defineRouteConfig({ label: "Claude for partners", icon: Sparkles })

export const handle = { breadcrumb: () => "Claude for partners" }
