import { BuildingStorefront } from "@medusajs/icons"
import { Button, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { ListSkeleton } from "../skeleton"

/**
 * Wraps children that require a partner store to exist.
 * Shows a prompt to create a store if none exists,
 * instead of loading infinitely.
 */
export const RequiresStore = ({
  children,
  header,
  loading,
}: {
  children: React.ReactNode
  /** Drawn at the top of the "No store created" card, e.g. a page header. */
  header?: React.ReactNode
  /** The skeleton to show while we look, when the content is not a page section. */
  loading?: React.ReactNode
}) => {
  const { stores, isPending } = usePartnerStores()

  if (isPending) {
    return (
      loading ?? (
        <Container className="p-0">
          <ListSkeleton rows={5} />
        </Container>
      )
    )
  }

  const store = stores?.[0]

  if (!store) {
    const prompt = (
      <div className="flex flex-col items-center justify-center gap-y-4 py-16">
        <div className="bg-ui-bg-base flex h-14 w-14 items-center justify-center rounded-lg border shadow-sm">
          <BuildingStorefront className="text-ui-fg-subtle h-7 w-7" />
        </div>
        <div className="text-center">
          <Heading level="h2">No store created</Heading>
          <Text size="small" className="text-ui-fg-subtle mt-1">
            Create a store first to manage regions, sales channels, locations,
            and tax settings.
          </Text>
        </div>
        <Button variant="secondary" size="small" asChild>
          <Link to="/create-store">Create Store</Link>
        </Button>
      </div>
    )
    return header ? (
      <Container className="divide-y p-0">
        {header}
        {prompt}
      </Container>
    ) : (
      <Container className="p-0">{prompt}</Container>
    )
  }

  return <>{children}</>
}
