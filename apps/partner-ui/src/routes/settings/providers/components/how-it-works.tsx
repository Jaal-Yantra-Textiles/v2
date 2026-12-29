import { Button, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { StackedDrawer } from "../../../../components/modals"

/** The rest of the story, one layer up, so the form stays short. */
export const HowItWorks = ({ items }: { items: [string, string][] }) => {
  const { t } = useTranslation()
  const title = String(t("partner.providers.howItWorks", "How this works"))
  return (
    <StackedDrawer id="provider-how-it-works">
      <StackedDrawer.Trigger asChild>
        <Button type="button" variant="transparent" size="small" className="text-ui-fg-interactive self-start px-0">
          {title}
        </Button>
      </StackedDrawer.Trigger>
      <StackedDrawer.Content>
        <StackedDrawer.Header>
          <StackedDrawer.Title>{title}</StackedDrawer.Title>
          <StackedDrawer.Description className="sr-only">{items[0][0]}</StackedDrawer.Description>
        </StackedDrawer.Header>
        <StackedDrawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          {items.map(([heading, text]) => (
            <div key={heading} className="flex flex-col gap-y-1">
              <Text size="small" weight="plus">
                {heading}
              </Text>
              <Text size="small" className="text-ui-fg-subtle">
                {text}
              </Text>
            </div>
          ))}
        </StackedDrawer.Body>
      </StackedDrawer.Content>
    </StackedDrawer>
  )
}
