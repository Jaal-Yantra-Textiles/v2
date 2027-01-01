/**
 * The ready-made staff roles. They are code, not rows: their ids are fixed,
 * an assignment points at the id, and nobody can edit or delete them from a
 * screen. "Full access" is the one role that may do everything, including
 * routes nobody has put in an area yet.
 */
import { completeGrid, gridWith, type AccessGrid } from "./areas"

export const FULL_ACCESS_ROLE_ID = "accrole_full_access"

export type AccessRoleView = {
  id: string
  name: string
  description: string | null
  side: "staff" | "partner"
  /** True for a ready-made role. */
  ready_made: boolean
  full_access: boolean
  grid: AccessGrid
}

const role = (
  id: string,
  name: string,
  description: string,
  grid: Partial<AccessGrid>
): AccessRoleView => ({
  id,
  name,
  description,
  side: "staff",
  ready_made: true,
  full_access: false,
  grid: completeGrid(grid),
})

export const READY_MADE_STAFF_ROLES: readonly AccessRoleView[] = [
  {
    id: FULL_ACCESS_ROLE_ID,
    name: "Full access",
    description: "Everything, including team, roles, keys and company records. At least one person always holds it.",
    side: "staff",
    ready_made: true,
    full_access: true,
    grid: gridWith("approve"),
  },
  role("accrole_operations", "Operations", "Runs the day-to-day: orders, designs, production, materials, partners, shipping.", {
    orders: "manage", designs: "manage", production: "manage", materials: "manage", partners: "manage",
    shipping: "manage", products: "manage", messages: "manage",
    money: "view", storefronts: "view", marketing: "view", ai: "view", ops: "view",
  }),
  role("accrole_production", "Production", "Designs, production runs and materials.", {
    designs: "manage", production: "manage", materials: "manage",
    orders: "view", partners: "view", shipping: "view", products: "view",
  }),
  role("accrole_accounts", "Accounts", "Payouts, bills, credits and refunds. Sees the work the money is for.", {
    money: "approve",
    orders: "view", designs: "view", production: "view", materials: "view", partners: "view", shipping: "view",
  }),
  role("accrole_support", "Customer support", "Orders, customers and messages.", {
    orders: "manage", messages: "manage",
    designs: "view", production: "view", shipping: "view", products: "view", storefronts: "view",
  }),
  role("accrole_catalogue", "Catalogue & content", "Products, storefronts, marketing and AI tools.", {
    products: "manage", storefronts: "manage", marketing: "manage", ai: "manage",
    orders: "view", designs: "view",
  }),
  role("accrole_view_only", "View only", "Can look at everything except company records and the team. Changes nothing.", {
    orders: "view", designs: "view", production: "view", materials: "view", partners: "view", money: "view",
    shipping: "view", products: "view", storefronts: "view", marketing: "view", messages: "view", ai: "view", ops: "view",
  }),
]

export const readyMadeRole = (id: string | null | undefined): AccessRoleView | null =>
  READY_MADE_STAFF_ROLES.find((r) => r.id === id) ?? null

export const isReadyMadeRoleId = (id: string | null | undefined): boolean => !!readyMadeRole(id)
