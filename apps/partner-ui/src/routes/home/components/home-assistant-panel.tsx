import { ArrowUpRightOnBox, Plus, Sparkles, XMark } from "@medusajs/icons"
import { IconButton, Text, Tooltip } from "@medusajs/ui"
import { useCallback, useState } from "react"
import { Link } from "react-router-dom"

import { ChatThread } from "../../assistant/components/chat-thread"

/**
 * The Assistant beside Home, on wide screens — the same chat as the Assistant
 * page (it saves to the same history), so a question started here can be
 * picked up there. "New chat" starts fresh; the arrow opens the full page.
 *
 * Hidden below `xl`, where there is no room beside the cards; the Assistant
 * stays one tap away in the sidebar there. Closing it is remembered per
 * browser.
 */
const STORAGE_KEY = "partner_home_assistant_open"

const readOpen = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0"
  } catch {
    return true
  }
}

export const useHomeAssistantOpen = () => {
  const [open, setOpenState] = useState(readOpen)
  const setOpen = useCallback((v: boolean) => {
    setOpenState(v)
    try {
      localStorage.setItem(STORAGE_KEY, v ? "1" : "0")
    } catch {
      /* private mode: just not remembered */
    }
  }, [])
  return [open, setOpen] as const
}

export const HomeAssistantPanel = ({ onClose }: { onClose: () => void }) => {
  const [threadKey, setThreadKey] = useState(0)
  const [conversationId, setConversationId] = useState<string | null>(null)

  return (
    <aside className="bg-ui-bg-base shadow-elevation-card-rest sticky top-3 hidden h-[calc(100dvh-88px)] w-[380px] shrink-0 flex-col overflow-hidden rounded-xl xl:flex">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-x-2">
          <Sparkles className="text-ui-fg-subtle" />
          <Text size="small" weight="plus">
            Assistant
          </Text>
        </div>
        <div className="flex items-center gap-x-1">
          <Tooltip content="New chat">
            <IconButton
              size="small"
              variant="transparent"
              onClick={() => {
                setConversationId(null)
                setThreadKey((k) => k + 1)
              }}
            >
              <Plus />
            </IconButton>
          </Tooltip>
          <Tooltip content="Open the full Assistant">
            <IconButton size="small" variant="transparent" asChild>
              <Link to="/assistant">
                <ArrowUpRightOnBox />
              </Link>
            </IconButton>
          </Tooltip>
          <Tooltip content="Hide">
            <IconButton size="small" variant="transparent" onClick={onClose}>
              <XMark />
            </IconButton>
          </Tooltip>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatThread
          key={threadKey}
          conversationId={conversationId}
          initialMessages={[]}
          onCreated={(id) => setConversationId(id)}
        />
      </div>
    </aside>
  )
}
