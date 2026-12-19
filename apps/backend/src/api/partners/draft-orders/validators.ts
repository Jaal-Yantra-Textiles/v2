import { z } from "@medusajs/framework/zod"

/** A buyer: an existing customer of the store by id, or a new one. */
export const DraftCustomerSchema = z
  .object({
    id: z.string().min(1).optional(),
    type: z.enum(["individual", "business"]).optional(),
    email: z.string().email().optional(),
    first_name: z.string().max(200).optional(),
    last_name: z.string().max(200).optional(),
    phone: z.string().max(40).optional(),
    company_name: z.string().max(200).optional(),
    gstin: z.string().max(20).optional(),
  })
  .strict()

export const DraftAddressSchema = z
  .object({
    first_name: z.string().max(200).optional(),
    last_name: z.string().max(200).optional(),
    company: z.string().max(200).optional(),
    address_1: z.string().max(300).optional(),
    address_2: z.string().max(300).optional(),
    city: z.string().max(200).optional(),
    province: z.string().max(200).optional(),
    postal_code: z.string().max(20).optional(),
    country_code: z.string().length(2).optional(),
    phone: z.string().max(40).optional(),
  })
  .strict()

const NewProductSchema = z
  .object({
    title: z.string().min(1).max(300),
    price: z.number().min(0),
    description: z.string().max(5000).optional(),
    thumbnail: z.string().url().optional(),
  })
  .strict()

/** One line: a variant from the catalogue, or a product made on the way. */
export const DraftItemSchema = z.union([
  z
    .object({
      variant_id: z.string().min(1),
      quantity: z.number().int().min(1),
      unit_price: z.number().min(0).optional(),
    })
    .strict(),
  z
    .object({
      new_product: NewProductSchema,
      quantity: z.number().int().min(1),
      unit_price: z.number().min(0).optional(),
    })
    .strict(),
])

export const PartnerCreateDraftOrderReq = z
  .object({
    customer: DraftCustomerSchema,
    items: z.array(DraftItemSchema).min(1).max(100),
    shipping_address: DraftAddressSchema.optional(),
    note: z.string().max(2000).optional(),
  })
  .strict()

export const PartnerUpdateDraftOrderReq = z
  .object({
    email: z.string().email().optional(),
    shipping_address: DraftAddressSchema.optional(),
    note: z.string().max(2000).optional(),
    customer_type: z.enum(["individual", "business"]).optional(),
    company_name: z.string().max(200).optional(),
    gstin: z.string().max(20).optional(),
  })
  .strict()

export const PartnerEditDraftItemsReq = z
  .object({
    add: z.array(DraftItemSchema).max(100).optional(),
    update: z
      .array(
        z
          .object({
            id: z.string().min(1),
            quantity: z.number().int().min(0).optional(),
            unit_price: z.number().min(0).optional(),
          })
          .strict()
      )
      .max(100)
      .optional(),
  })
  .strict()

/** Money actions on an order: look first (preview), then act (confirm). */
export const PartnerOrderMoneyActionReq = z
  .object({
    preview: z.boolean().optional(),
    confirm: z.boolean().optional(),
    /** payment-link only: false = make the link, send no email. */
    send_email: z.boolean().optional(),
  })
  .strict()
