import { beginRma, listRma } from "../lib/order-rma"

export const GET = listRma("exchange")
export const POST = beginRma("exchange")
