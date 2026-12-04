import { Badge, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import { MakerProduct, useMakerProducts } from "../../../hooks/api/maker-products"

/**
 * Products → Made by you (#2732): your products that other sellers on JYT list
 * on their stores. Add who made them, how, and photos of the work.
 */
export const MadeByYouList = () => {
  const { getWidgets } = useExtension()
  const { products, isPending, isError, error } = useMakerProducts()
  if (isError) throw error

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("made-by-you.list.before" as any),
        after: getWidgets("made-by-you.list.after" as any),
      }}
    >
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>Made by you</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Your work that other sellers on JYT sell on their stores. Add the people who made each piece, how it is made,
            and photos of the work. The seller keeps the price and the product photos.
          </Text>
        </div>
        {isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
          </div>
        ) : !products.length ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">No other seller lists your products yet.</Text>
          </div>
        ) : (
          products.map((p) => <Row key={p.id} p={p} />)
        )}
      </Container>
    </SingleColumnPage>
  )
}

const Row = ({ p }: { p: MakerProduct }) => (
  <Link to={`/products/made-by-you/${p.id}`} className="flex items-center gap-x-4 px-6 py-4 hover:bg-ui-bg-base-hover">
    {p.thumbnail ? (
      <img src={p.thumbnail} alt="" className="h-10 w-10 shrink-0 rounded-md border object-cover" />
    ) : (
      <div className="bg-ui-bg-component h-10 w-10 shrink-0 rounded-md border" />
    )}
    <div className="flex min-w-0 flex-1 flex-col">
      <Text size="small" weight="plus" className="truncate">{p.title}</Text>
      {p.seller_name && (
        <Text size="small" className="text-ui-fg-subtle truncate">Sold by {p.seller_name}</Text>
      )}
    </div>
    {p.status !== "published" && (
      <Badge size="2xsmall" color="grey">
        Not on sale
      </Badge>
    )}
  </Link>
)
