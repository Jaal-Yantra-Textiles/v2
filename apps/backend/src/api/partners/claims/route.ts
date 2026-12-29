import { beginRma, listRma } from "../lib/order-rma"

export const GET = listRma("claim")
export const POST = beginRma("claim")
