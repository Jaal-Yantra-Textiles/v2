import { useForm, useWatch } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@medusajs/framework/zod"
import { Badge, Button, Checkbox, Heading, Input, Select, Switch, Text, toast } from "@medusajs/ui"

import { RouteFocusModal } from "../../../components/modal/route-focus-modal"
import { KeyboundForm } from "../../../components/utilitites/key-bound-form"
import { useRouteModal } from "../../../components/modal/use-route-modal"
import { Form } from "../../../components/common/form"
import { useCreatePartnerWithAdmin, useProducerPlans } from "../../../hooks/api/partners-admin"
import { usePersonTypes } from "../../../hooks/api/persontype"

// Use literal tuples to avoid TS enum widening issues with z.enum
const ROLE_ENUM = ["owner", "admin", "manager"] as const
const STATUS_ENUM = ["active", "inactive", "pending"] as const
const WORKSPACE_TYPE_ENUM = ["seller", "manufacturer", "individual", "designer"] as const

const partnerAdminSchema = z.object({
  partner: z.object({
    name: z.string().min(1, "Name is required"),
    handle: z.string().optional(),
    logo: z
      .string()
      .url("Must be a valid URL")
      .optional()
      .or(z.literal(""))
      .transform((v) => (v === "" ? undefined : v)),
    status: z.enum(STATUS_ENUM).default("pending"),
    // Mark optional with default to align resolver inferred type
    is_verified: z.boolean().optional().default(false),
    workspace_type: z.enum(WORKSPACE_TYPE_ENUM).default("manufacturer"),
  }),
  // Off for a supplier we only buy from: no admin, no sign-in, no email
  // (#2386). The admin fields are then ignored, so they are checked below
  // only when a login is wanted.
  with_login: z.boolean().optional().default(true),
  admin: z.object({
    email: z.string().optional().default(""),
    first_name: z.string().optional().default(""),
    last_name: z.string().optional().default(""),
    phone: z.string().optional(),
    role: z.enum(ROLE_ENUM).default("owner"),
  }),
  // Person type IDs to link after creation (only for individual workspace type)
  person_type_ids: z.array(z.string()).optional().default([]),
  // What they will do here (#2732). Maker = takes work from producers and
  // drop-ships for sellers. Producer = on a plan with the producer tools.
  is_maker: z.boolean().optional().default(false),
  is_producer: z.boolean().optional().default(false),
  plan_id: z.string().optional(),
  comp_first_month: z.boolean().optional().default(false),
  // Optional: allow passing auth identity if already created
  auth_identity_id: z.string().optional(),
}).refine((v) => !v.is_producer || !!v.plan_id, {
  message: "Pick the producer plan",
  path: ["plan_id"],
}).superRefine((v, ctx) => {
  if (!v.with_login) return
  if (!z.string().email().safeParse(v.admin.email).success) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid email", path: ["admin", "email"] })
  }
  if (!v.admin.first_name?.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "First name is required", path: ["admin", "first_name"] })
  }
  if (!v.admin.last_name?.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Last name is required", path: ["admin", "last_name"] })
  }
})

const CreatePartnerComponent = () => {
  const form = useForm({
    defaultValues: {
      partner: {
        name: "",
        handle: "",
        logo: "",
        status: "pending",
        is_verified: false,
        workspace_type: "manufacturer",
      },
      with_login: true,
      admin: {
        email: "",
        first_name: "",
        last_name: "",
        phone: "",
        role: "owner",
      },
      person_type_ids: [] as string[],
      is_maker: false,
      is_producer: false,
      plan_id: undefined as string | undefined,
      comp_first_month: false,
      auth_identity_id: undefined,
    },
    resolver: zodResolver(partnerAdminSchema),
    mode: "onChange",
  })

  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useCreatePartnerWithAdmin()

  const workspaceType = useWatch({ control: form.control, name: "partner.workspace_type" })
  const { personTypes } = usePersonTypes({ limit: 100 })
  const isProducer = useWatch({ control: form.control, name: "is_producer" })
  const withLogin = useWatch({ control: form.control, name: "with_login" })
  const { plans: producerPlans } = useProducerPlans()

  const onSubmit = form.handleSubmit(async (data) => {
    try {
      const validated = partnerAdminSchema.parse(data)
      const payload = {
        partner: {
          name: validated.partner.name,
          handle: validated.partner.handle || undefined,
          logo: validated.partner.logo,
          status: validated.partner.status,
          is_verified: validated.partner.is_verified,
          workspace_type: validated.partner.workspace_type,
          ...(validated.is_maker ? { accepts_partner_work: true, dropship_listed: true } : {}),
        },
        ...(validated.with_login
          ? {
              admin: {
                email: validated.admin.email,
                first_name: validated.admin.first_name,
                last_name: validated.admin.last_name,
                phone: validated.admin.phone || undefined,
                role: validated.admin.role,
              },
            }
          : {}),
        ...(validated.is_producer && validated.plan_id
          ? { plan: { plan_id: validated.plan_id, skip_payment: validated.comp_first_month } }
          : {}),
        auth_identity_id: validated.auth_identity_id,
      }

      await mutateAsync(payload, {
        onSuccess: async ({ partner }) => {
          // Link person types if workspace_type is individual
          if (
            validated.partner.workspace_type === "individual" &&
            validated.person_type_ids &&
            validated.person_type_ids.length > 0
          ) {
            try {
              const { sdk } = await import("../../../lib/config.js")
              await sdk.client.fetch(`/admin/partners/${partner.id}/person-types`, {
                method: "POST",
                body: { person_type_ids: validated.person_type_ids },
              })
            } catch (e) {
              console.error("Failed to link person types", e)
            }
          }
          toast.success(`Partner ${partner.name} created`)
          handleSuccess(`/partners/${partner.id}`)
        },
        onError: (err: any) => {
          toast.error(err.message)
        },
      })
    } catch (e) {
      if (e instanceof z.ZodError) {
        const first = e.errors[0]
        toast.error(`${first.path.join(".")}: ${first.message}`)
      } else {
        toast.error("Unexpected error")
        console.error(e)
      }
    }
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex flex-1 flex-col overflow-hidden">
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto py-8 md:py-16 px-4 md:px-6">
          <div className="flex w-full max-w-[720px] flex-col gap-y-6 md:gap-y-8">
            <div>
              <Heading className="text-xl md:text-2xl">{"Create a new Partner"}</Heading>
              <Text size="small" className="text-ui-fg-subtle mt-1">
                {"Add their sign-in below, or turn it off for a supplier who never needs the portal."}
              </Text>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Form.Field
                control={form.control}
                name="partner.name"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Partner Name"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="partner.handle"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>{"Handle"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" placeholder="acme" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="partner.logo"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>{"Logo URL"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" placeholder="https://..." {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="partner.status"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Status"}</Form.Label>
                    <Form.Control>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <Select.Trigger>
                          <Select.Value placeholder="Select status" />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="active">Active</Select.Item>
                          <Select.Item value="inactive">Inactive</Select.Item>
                          <Select.Item value="pending">Pending</Select.Item>
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="partner.is_verified"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>{"Verified"}</Form.Label>
                    <Form.Control>
                      <div className="flex items-center gap-2">
                        <Switch className="shrink-0" checked={field.value} onCheckedChange={field.onChange} />
                        <Text size="small" className="text-ui-fg-subtle">{"Mark as verified"}</Text>
                      </div>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="partner.workspace_type"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Workspace Type"}</Form.Label>
                    <Form.Control>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <Select.Trigger>
                          <Select.Value placeholder="Select workspace type" />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="seller">Seller</Select.Item>
                          <Select.Item value="manufacturer">Manufacturer</Select.Item>
                          <Select.Item value="individual">Individual</Select.Item>
                          <Select.Item value="designer">Designer</Select.Item>
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            </div>

            <div>
              <Heading level="h2" className="text-lg md:text-xl">{"What will they do here?"}</Heading>
              <Text size="small" className="text-ui-fg-subtle mt-1">
                {"Choose any that apply. You can change these later."}
              </Text>
              <div className="mt-3 flex flex-col gap-y-3">
                <Form.Field
                  control={form.control}
                  name="is_maker"
                  render={({ field }) => (
                    <Form.Item>
                      <div className="flex items-start gap-x-3">
                        <Form.Control>
                          <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                        </Form.Control>
                        <div>
                          <Form.Label>{"Maker"}</Form.Label>
                          <Text size="small" className="text-ui-fg-subtle">
                            {"Makes for others: producers can send them estimate requests, and sellers can find them to ship orders straight to buyers."}
                          </Text>
                        </div>
                      </div>
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="is_producer"
                  render={({ field }) => (
                    <Form.Item>
                      <div className="flex items-start gap-x-3">
                        <Form.Control>
                          <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                        </Form.Control>
                        <div>
                          <Form.Label>{"Producer"}</Form.Label>
                          <Text size="small" className="text-ui-fg-subtle">
                            {"Buys from weavers and sends work to makers. Comes with a plan that has the producer tools."}
                          </Text>
                        </div>
                      </div>
                    </Form.Item>
                  )}
                />
                {isProducer && (
                  <div className="grid grid-cols-1 gap-4 pl-7 md:grid-cols-2">
                    <Form.Field
                      control={form.control}
                      name="plan_id"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Label>{"Producer plan"}</Form.Label>
                          <Form.Control>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <Select.Trigger>
                                <Select.Value placeholder="Select plan" />
                              </Select.Trigger>
                              <Select.Content>
                                {producerPlans.map((plan) => (
                                  <Select.Item key={plan.id} value={plan.id}>
                                    {`${plan.name} · ${(plan.currency_code || "inr").toUpperCase()} ${plan.price}/month`}
                                  </Select.Item>
                                ))}
                              </Select.Content>
                            </Select>
                          </Form.Control>
                          {producerPlans.length === 0 && (
                            <Text size="small" className="text-ui-fg-error">
                              {"No active plan has the producer tools. Turn on \"producer\" in a plan first."}
                            </Text>
                          )}
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                    <Form.Field
                      control={form.control}
                      name="comp_first_month"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Label>{"First month free"}</Form.Label>
                          <div className="flex items-center gap-x-2">
                            <Form.Control>
                              <Switch className="shrink-0" checked={!!field.value} onCheckedChange={field.onChange} />
                            </Form.Control>
                            <Text size="small" className="text-ui-fg-subtle">
                              {"Records the first month as paid by us"}
                            </Text>
                          </div>
                        </Form.Item>
                      )}
                    />
                  </div>
                )}
              </div>
            </div>

            {workspaceType === "individual" && personTypes && personTypes.length > 0 && (
              <div>
                <Heading level="h2" className="text-lg md:text-xl">{"Person Types"}</Heading>
                <Text size="small" className="text-ui-fg-subtle mt-1">
                  {"Select the roles this individual performs"}
                </Text>
                <div className="mt-3 flex flex-wrap gap-2">
                  {personTypes.map((pt: any) => {
                    const selectedIds = form.watch("person_type_ids") || []
                    const isSelected = selectedIds.includes(pt.id)
                    return (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => {
                          const current = form.getValues("person_type_ids") || []
                          if (current.includes(pt.id)) {
                            form.setValue(
                              "person_type_ids",
                              current.filter((id: string) => id !== pt.id)
                            )
                          } else {
                            form.setValue("person_type_ids", [...current, pt.id])
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-all ${
                          isSelected
                            ? "border-ui-border-interactive bg-ui-bg-interactive text-ui-fg-on-color"
                            : "border-ui-border-base hover:shadow-elevation-card-hover"
                        }`}
                      >
                        {pt.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div>
              <Heading level="h2" className="text-lg md:text-xl">{"Portal sign-in"}</Heading>
              <Form.Field
                control={form.control}
                name="with_login"
                render={({ field }) => (
                  <Form.Item className="mt-3">
                    <div className="flex items-start gap-x-3">
                      <Form.Control>
                        <Switch checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                      </Form.Control>
                      <div>
                        <Form.Label>{"Give them a sign-in"}</Form.Label>
                        <Text size="small" className="text-ui-fg-subtle">
                          {field.value
                            ? "We create their admin and email them a temporary password."
                            : "No admin, no sign-in and no email. Use Add Admin on the partner page to invite them later."}
                        </Text>
                      </div>
                    </div>
                  </Form.Item>
                )}
              />
            </div>

            {withLogin && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Form.Field
                control={form.control}
                name="admin.email"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Admin Email"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="admin.role"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Role"}</Form.Label>
                    <Form.Control>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <Select.Trigger>
                          <Select.Value placeholder="Select role" />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="owner">Owner</Select.Item>
                          <Select.Item value="admin">Admin</Select.Item>
                          <Select.Item value="manager">Manager</Select.Item>
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="admin.first_name"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"First Name"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" required {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="admin.last_name"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{"Last Name"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" required {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <Form.Field
                control={form.control}
                name="admin.phone"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>{"Phone"}</Form.Label>
                    <Form.Control>
                      <Input autoComplete="off" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            </div>
            )}
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer className="px-4 py-3 md:px-6 md:py-4">
          <div className="flex flex-col-reverse sm:flex-row justify-end items-center gap-y-2 gap-x-2 w-full">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary" className="w-full sm:w-auto">
                {"Cancel"}
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" variant="primary" type="submit" isLoading={isPending} className="w-full sm:w-auto">
              {"Create"}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

const CreatePartnerModal = () => {
  return (
    <RouteFocusModal>
      <CreatePartnerComponent />
    </RouteFocusModal>
  )
}

export default CreatePartnerModal
