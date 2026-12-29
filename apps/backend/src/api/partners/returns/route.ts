import { beginRma, listRma } from "../lib/order-rma"

export const GET = listRma("return")
export const POST = beginRma("return")
