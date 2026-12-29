import {
  Badge,
  Button,
  Container,
  Drawer,
  Heading,
  Input,
  Label,
  Switch,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { Link } from "react-router-dom"

import {
  usePartnerAiAssistant,
  useRemovePartnerClaudeKey,
  useSavePartnerClaudeKey,
  useUpdatePartnerAiAssistant,
  type PartnerAiAssistant,
} from "../../hooks/api/claude"
import { TextSkeleton } from "../table/skeleton"

export const usd = (n: number) => `$${n.toFixed(2)}`

const SOURCE = {
  own: { label: "Own Claude key", color: "green" },
  jyt: { label: "Claude, paid by JYT", color: "blue" },
  standard: { label: "Standard model", color: "grey" },
} as const

/** Which model answers this partner's assistant, and who pays for it. */
export const PartnerAiAssistantSection = ({ partnerId }: { partnerId: string }) => {
  const { data, isPending, isError } = usePartnerAiAssistant(partnerId)
  const update = useUpdatePartnerAiAssistant(partnerId)
  const [editing, setEditing] = useState(false)

  const onSwitch = async (enabled: boolean) => {
    try {
      await update.mutateAsync({ enabled })
      toast.success(enabled ? "Claude is on for this partner" : "Back on the standard model")
    } catch (e: any) {
      toast.error("Could not change it", { description: e?.message })
    }
  }

  return (
    <Container className="divide-y p-0" data-testid="partner-ai-assistant">
      <div className="flex items-center justify-between gap-x-2 px-6 py-4">
        <Heading level="h2">AI assistant</Heading>
        {data ? (
          <Badge size="2xsmall" color={SOURCE[data.source].color}>
            {SOURCE[data.source].label}
          </Badge>
        ) : null}
      </div>
      {isPending ? (
        <div className="flex flex-col gap-y-2 px-6 py-4">
          <TextSkeleton size="small" characters={24} />
          <TextSkeleton size="small" characters={16} />
        </div>
      ) : isError || !data ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">Could not load the assistant settings.</Text>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-x-4 px-6 py-4">
            <div className="flex flex-col">
              <Label htmlFor="jyt-claude" size="small" weight="plus">Claude, paid by JYT</Label>
              {data.jyt_key_saved ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {usd(data.provided.cost_usd)} of {usd(data.provided.limit_usd)} this month, {data.provided.questions}{" "}
                  {data.provided.questions === 1 ? "question" : "questions"}
                </Text>
              ) : (
                <Text size="small" className="text-ui-fg-subtle">
                  No JYT key yet. <Link to="/settings/claude" className="text-ui-fg-interactive">Set it up</Link>
                </Text>
              )}
              {data.provided.limit_reached ? (
                <Text size="small" className="text-ui-fg-error">Limit reached. The standard model answers.</Text>
              ) : data.switched_on && data.problem ? (
                <Text size="small" className="text-ui-fg-error">{data.problem}</Text>
              ) : null}
            </div>
            <Switch
              id="jyt-claude"
              className="shrink-0"
              checked={data.switched_on}
              disabled={update.isPending || (!data.jyt_key_saved && !data.switched_on)}
              onCheckedChange={onSwitch}
            />
          </div>
          <div className="flex items-start justify-between gap-x-4 px-6 py-4">
            <div className="flex flex-col">
              <Text size="small" weight="plus">Their own Claude key</Text>
              <Text size="small" className="text-ui-fg-subtle">
                {data.own
                  ? `Saved (${data.own.provider.api_key_hint ?? "…"}), ${usd(data.own.cost_usd)} this month`
                  : "None. If added, it is used first."}
              </Text>
              {data.own?.problem ? <Text size="small" className="text-ui-fg-error">{data.own.problem}</Text> : null}
            </div>
            <Button size="small" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
          </div>
          <EditDrawer partnerId={partnerId} data={data} open={editing} onOpenChange={setEditing} />
        </>
      )}
    </Container>
  )
}

const EditDrawer = ({
  partnerId,
  data,
  open,
  onOpenChange,
}: {
  partnerId: string
  data: PartnerAiAssistant
  open: boolean
  onOpenChange: (open: boolean) => void
}) => (
  <Drawer open={open} onOpenChange={onOpenChange}>
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>AI assistant</Drawer.Title>
        <Drawer.Description>The monthly limit on JYT's credit, and the partner's own key.</Drawer.Description>
      </Drawer.Header>
      {/* Mounted per opening, so a typed key never outlives the drawer. */}
      {open ? <EditForm partnerId={partnerId} data={data} onDone={() => onOpenChange(false)} /> : null}
    </Drawer.Content>
  </Drawer>
)

const EditForm = ({ partnerId, data, onDone }: { partnerId: string; data: PartnerAiAssistant; onDone: () => void }) => {
  const update = useUpdatePartnerAiAssistant(partnerId)
  const saveKey = useSavePartnerClaudeKey(partnerId)
  const removeKey = useRemovePartnerClaudeKey(partnerId)
  const prompt = usePrompt()
  const before = data.own_limit_usd === null ? "" : String(data.own_limit_usd)
  const [limit, setLimit] = useState(before)
  const [key, setKey] = useState("")

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      if (limit.trim() !== before) await update.mutateAsync({ limit_usd: limit.trim() ? Number(limit) : null })
      if (key.trim()) await saveKey.mutateAsync({ api_key: key.trim() })
      toast.success("Saved")
      onDone()
    } catch (err: any) {
      toast.error("Could not save", { description: err?.message })
    }
  }

  const onRemove = async () => {
    const confirmed = await prompt({
      title: "Remove the Claude key you saved?",
      description: "The key is deleted. A key the partner added stays and is used next, then JYT's Claude if it is on, then the standard model.",
      confirmText: "Remove key",
      cancelText: "Cancel",
    })
    if (!confirmed) return
    try {
      await removeKey.mutateAsync()
      toast.success("Key removed")
      onDone()
    } catch (err: any) {
      toast.error("Could not remove the key", { description: err?.message })
    }
  }

  return (
    <form className="flex flex-1 flex-col overflow-hidden" onSubmit={onSubmit}>
      <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="claude-limit" size="small" weight="plus">Monthly limit in USD</Label>
          <Input
            id="claude-limit"
            type="number"
            min={0}
            max={2000}
            step="0.01"
            value={limit}
            placeholder={`${data.standard_limit_usd} (standard)`}
            onChange={(e) => setLimit(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="claude-key" size="small" weight="plus">Their own Claude API key</Label>
          <Input
            id="claude-key"
            type="password"
            autoComplete="off"
            value={key}
            placeholder={data.own ? `Saved (${data.own.provider.api_key_hint ?? "…"}). Paste a new one to use instead.` : "sk-ant-..."}
            onChange={(e) => setKey(e.target.value)}
          />
          <Text size="xsmall" className="text-ui-fg-subtle">The partner pays for this one. JYT's limit does not apply.</Text>
          {data.staff_key_saved ? (
            <Button type="button" variant="transparent" size="small" className="self-start text-ui-fg-error" onClick={onRemove} isLoading={removeKey.isPending}>
              Remove the key you saved
            </Button>
          ) : null}
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild>
          <Button type="button" size="small" variant="secondary">Cancel</Button>
        </Drawer.Close>
        <Button type="submit" size="small" isLoading={update.isPending || saveKey.isPending}>Save</Button>
      </Drawer.Footer>
    </form>
  )
}
