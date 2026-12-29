import { Alert, Button, Heading, Input, Select, Switch, Text, toast } from "@medusajs/ui"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@medusajs/framework/zod"
import { useCreateSocialPlatform } from "../../hooks/api/social-platforms"
import { KeyboundForm } from "../utilitites/key-bound-form"
import { Form } from "../common/form"
import { RouteFocusModal } from "../modal/route-focus-modal"
import { useRouteModal } from "../modal/use-route-modal"
import { getCloudflareModelWarning } from "./cloudflare-model-warning"
import { buildApiConfig } from "./api-config"
import {
  KNOWN_AI_ROLES,
  KNOWN_ROLE_VALUES,
  CUSTOM_ROLE_SENTINEL,
  ROLE_SLUG_REGEX,
  resolveRoleValue,
} from "./ai-roles"

/**
 * Tailored "Create AI provider" form.
 *
 * Sits alongside the generic CreateSocialPlatformComponent. We split it
 * out because the AI shape is small and well-defined (api_key + a few
 * provider-specific fields), and embedding it as another category branch
 * inside the already-500-line create-social-platform form would bloat
 * the validation logic for everyone.
 *
 * What this writes:
 *   - category = "ai"
 *   - auth_type = "bearer"
 *   - metadata.provider_type ∈ {openrouter, dashscope, cloudflare, vercel_ai_gateway, groq, bazaarlink, fal, custom}
 *   - metadata.role ∈ KNOWN_AI_ROLES (see ai-roles.ts) OR any custom slug
 *   - metadata.is_default = true/false
 *   - api_config.api_key (plaintext on the wire — the
 *     social-platform-credentials-encryption subscriber encrypts in
 *     place after the create event fires)
 *   - api_config.default_model
 *   - api_config.account_id    (cloudflare only)
 *   - api_config.base_url      (vercel_ai_gateway + custom)
 *   - base_url (column)        (vercel_ai_gateway + custom, mirrored for searchability)
 *
 * Consumed by mastra/services/ai-platforms.ts:getAiPlatformForRole.
 */
const ProviderTypeEnum = z.enum([
  "openrouter",
  "dashscope",
  "cloudflare",
  "vercel_ai_gateway",
  "fal",
  "groq",
  "bazaarlink",
  "anthropic",
  "custom",
  // System One — typed judgments for pre-classification (lib/ai/classify.ts).
  "typesafe",
  "codiv",
  "openjev",
  "featherless",
])

/** Providers that serve pre-classification rather than text generation. */
const SYSTEM_ONE_PROVIDERS = ["typesafe", "codiv", "openjev", "featherless"] as const
/** Keyless System One servers (self-hosted OpenJev, the Featherless demo). */
const isKeyless = (p: string) => p === "openjev" || p === "featherless"
const isSystemOne = (p: string) => (SYSTEM_ONE_PROVIDERS as readonly string[]).includes(p)

const Schema = z.object({
  name: z.string().min(1, "Name is required"),
  provider_type: ProviderTypeEnum,
  // `role` holds either a known role value or the CUSTOM_ROLE_SENTINEL; when
  // the sentinel is selected, `custom_role` carries the free-form slug. The
  // resolver (mastra/services/ai-platforms.ts) is string-tolerant, so any slug
  // works — we only enforce a sane shape here.
  role: z.string().min(1, "Role is required"),
  custom_role: z.string().optional().default(""),
  is_default: z.boolean().optional().default(true),
  // Required except for keyless providers — enforced in superRefine below.
  api_key: z.string().optional().default(""),
  default_model: z.string().optional(),
  account_id: z.string().optional(),
  base_url: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  // System One only: the switch, and which tasks this row serves.
  pre_classification: z.boolean().optional().default(true),
  scopes: z.string().optional().default("*"),
  // Failover order among rows serving the same scope: 1 is tried first.
  priority: z.string().optional().default(""),
}).superRefine((data, ctx) => {
  if (!isKeyless(data.provider_type) && !(data.api_key ?? "").trim()) {
    ctx.addIssue({ code: "custom", path: ["api_key"], message: "API key is required" })
  }
  if ((data.priority ?? "").trim() && !/^[1-9]\d{0,2}$/.test((data.priority ?? "").trim())) {
    ctx.addIssue({ code: "custom", path: ["priority"], message: "A whole number, 1 = tried first" })
  }
  if (isSystemOne(data.provider_type)) {
    // Role is fixed to ai_classification on save; only the scopes need a shape.
    if (!/^(\*|[a-z0-9_]+)(\s*,\s*(\*|[a-z0-9_]+))*$/.test((data.scopes ?? "").trim())) {
      ctx.addIssue({
        code: "custom",
        path: ["scopes"],
        message: "Comma-separated scope slugs, e.g. partner_capability_scan — or * for every task",
      })
    }
    return
  }
  if (data.role === CUSTOM_ROLE_SENTINEL) {
    if (!ROLE_SLUG_REGEX.test((data.custom_role ?? "").trim())) {
      ctx.addIssue({
        code: "custom",
        path: ["custom_role"],
        message:
          "Use a lowercase slug like ai_marketing_vp (letters, digits, underscores)",
      })
    }
  } else if (!KNOWN_ROLE_VALUES.includes(data.role)) {
    ctx.addIssue({
      code: "custom",
      path: ["role"],
      message: "Select a role or choose Custom role…",
    })
  }
  if (data.provider_type === "cloudflare" && !data.account_id) {
    ctx.addIssue({
      code: "custom",
      path: ["account_id"],
      message: "Account ID is required for Cloudflare AI",
    })
  }
  if (
    (data.provider_type === "vercel_ai_gateway" ||
      data.provider_type === "custom") &&
    !data.base_url
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["base_url"],
      message: "Base URL is required for this provider type",
    })
  }
})

type FormValues = z.infer<typeof Schema>

const PROVIDER_LABELS: Record<z.infer<typeof ProviderTypeEnum>, string> = {
  openrouter: "OpenRouter",
  dashscope: "DashScope (Qwen)",
  cloudflare: "Cloudflare Workers AI",
  vercel_ai_gateway: "Vercel AI Gateway",
  fal: "FAL (image gen)",
  groq: "Groq",
  bazaarlink: "BazaarLink",
  anthropic: "Claude (Anthropic)",
  custom: "Custom (OpenAI-compatible)",
  typesafe: "TypeSafe — System One (Jev)",
  codiv: "Codiv — System One (OpenJev)",
  openjev: "OpenJev — self-hosted, no key",
  featherless: "Featherless demo — no key, 2k context, no privacy promise",
}

/** The cheapest Claude; the partner assistant always asks for this one. */
const CLAUDE_DEFAULT_MODEL = "claude-haiku-5-5"

const DEFAULT_MODEL_HINTS: Record<z.infer<typeof ProviderTypeEnum>, string> = {
  openrouter: "meta-llama/llama-3.3-70b-instruct:free",
  dashscope: "qwen-turbo  (chat) / text-embedding-v3 (embed)",
  cloudflare: "@cf/meta/llama-3.1-8b-instruct (chat) / @cf/baai/bge-base-en-v1.5 (embed)",
  vercel_ai_gateway: "openai/gpt-4o-mini",
  // Both hints are vision-capable and were measured on a document photo.
  // NOT qwen3.6-27b: it reasons in `<think>` and does not finish inside a
  // sane token budget, which reads as "the model returned nothing" (#1813).
  groq: "qwen/qwen3.8-27b (vision)",
  bazaarlink: "qwen/qwen3.7-flash:free (vision, free)",
  anthropic: CLAUDE_DEFAULT_MODEL,
  fal: "fal-ai/flux/schnell — optional; FAL endpoint is chosen per-call",
  custom: "your-model-id",
  typesafe: "jev-latest",
  codiv: "openjev-latest",
  openjev: "jev-latest",
  featherless: "featherless-ai/gemma-4-26B-A4B-classifier",
}

export const CreateAiPlatformComponent = () => {
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useCreateSocialPlatform()

  const form = useForm<FormValues>({
    resolver: zodResolver(Schema as any),
    defaultValues: {
      name: "",
      provider_type: "openrouter" as const,
      role: "ai_search_chat",
      custom_role: "",
      is_default: true,
      api_key: "",
      default_model: "",
      account_id: "",
      base_url: "",
      pre_classification: true,
      scopes: "*",
      priority: "",
    },
  })

  const providerType = form.watch("provider_type")
  const roleSelection = form.watch("role")
  const defaultModel = form.watch("default_model")
  const cloudflareModelWarning = getCloudflareModelWarning(
    providerType,
    defaultModel
  )

  const onSubmit = form.handleSubmit(async (values) => {
    // Single source of truth for the AI api_config shape (#427) — the edit
    // form builds the same blob via buildApiConfig("ai", …).
    const apiConfig = buildApiConfig("ai", values)

    try {
      await mutateAsync({
        name: values.name,
        category: "ai",
        auth_type: "bearer",
        status: "active",
        base_url:
          values.base_url && values.base_url.length > 0
            ? values.base_url
            : undefined,
        api_config: apiConfig,
        metadata: {
          provider_type: values.provider_type,
          // A System One row always serves the pre-classification role, so the
          // text-LLM resolver can never pick it up (lib/ai/classify.ts).
          role: isSystemOne(values.provider_type)
            ? "ai_classification"
            : resolveRoleValue(values),
          is_default: values.is_default ?? true,
          source: "admin_ui",
          ...(isSystemOne(values.provider_type)
            ? {
                pre_classification: values.pre_classification === true,
                scopes: (values.scopes || "*")
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
                ...((values.priority ?? "").trim()
                  ? { priority: Number(values.priority) }
                  : {}),
              }
            : {}),
        },
      })
      toast.success("AI provider created")
      handleSuccess("/settings/external-platforms")
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to create AI provider")
    }
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex h-full flex-col">
        <RouteFocusModal.Header>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">
                Cancel
              </Button>
            </RouteFocusModal.Close>
            <Button
              size="small"
              variant="primary"
              type="submit"
              isLoading={isPending}
            >
              Save
            </Button>
          </div>
        </RouteFocusModal.Header>
        <RouteFocusModal.Body className="flex flex-col items-center overflow-y-auto p-16">
          <div className="flex w-full max-w-[640px] flex-col gap-y-8">
            <div>
              <Heading>Create AI provider</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Configure a chat or embedding provider that storefront
                search and AI-using workflows will pick up at runtime.
                The API key is encrypted on save.
              </Text>
            </div>

            <Form.Field
              control={form.control}
              name="name"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>Name</Form.Label>
                  <Form.Control>
                    <Input
                      {...field}
                      placeholder="e.g. OpenRouter free, DashScope qwen, CF Workers AI"
                    />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Form.Field
                control={form.control}
                name="provider_type"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Provider</Form.Label>
                    <Form.Control>
                      <Select
                        value={field.value}
                        onValueChange={(v) => {
                          field.onChange(v)
                          if (v !== "anthropic") return
                          form.setValue("default_model", CLAUDE_DEFAULT_MODEL)
                          form.setValue("role", "ai_partner_claude")
                          if (!form.getValues("name")) form.setValue("name", "Claude for partners")
                        }}
                      >
                        <Select.Trigger>
                          <Select.Value placeholder="Select provider" />
                        </Select.Trigger>
                        <Select.Content>
                          {Object.entries(PROVIDER_LABELS).map(([v, label]) => (
                            <Select.Item key={v} value={v}>
                              {label}
                            </Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              {!isSystemOne(providerType) && (
              <Form.Field
                control={form.control}
                name="role"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Role</Form.Label>
                    <Form.Control>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <Select.Trigger>
                          <Select.Value placeholder="Select role" />
                        </Select.Trigger>
                        <Select.Content>
                          {KNOWN_AI_ROLES.map((r) => (
                            <Select.Item key={r.value} value={r.value}>
                              {r.label}
                            </Select.Item>
                          ))}
                          <Select.Item value={CUSTOM_ROLE_SENTINEL}>
                            Custom role…
                          </Select.Item>
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
              )}
            </div>

            {isSystemOne(providerType) && (
              <>
                <Form.Field
                  control={form.control}
                  name="pre_classification"
                  render={({ field }) => (
                    <Form.Item>
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex flex-col">
                          <Form.Label>Pre-classification on</Form.Label>
                          <Text size="small" className="text-ui-fg-subtle">
                            When on, tasks in the scopes below ask this model
                            their closed questions first and keep their LLM
                            path as the fallback. Off = the row does nothing.
                          </Text>
                        </div>
                        <Form.Control>
                          <Switch className="shrink-0"
                            checked={field.value === true}
                            onCheckedChange={(v: boolean) => field.onChange(v)}
                          />
                        </Form.Control>
                      </div>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="scopes"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Scopes</Form.Label>
                      <Form.Control>
                        <Input
                          {...field}
                          placeholder="partner_capability_scan  (or * for every task)"
                          autoComplete="off"
                        />
                      </Form.Control>
                      <Form.Hint>
                        Comma-separated task scopes this row serves. A row
                        naming a scope exactly wins over one serving <code>*</code>.
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>Failover priority</Form.Label>
                      <Form.Control>
                        <Input {...field} placeholder="1 = tried first, e.g. Codiv 1, TypeSafe 2, OpenJev 3" />
                      </Form.Control>
                      <Form.Hint>
                        Every switched-on row serving a scope is tried in this
                        order until one answers.
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </>
            )}

            {roleSelection === CUSTOM_ROLE_SENTINEL && !isSystemOne(providerType) && (
              <Form.Field
                control={form.control}
                name="custom_role"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Custom role</Form.Label>
                    <Form.Control>
                      <Input
                        {...field}
                        placeholder="e.g. ai_marketing_vp"
                        autoComplete="off"
                      />
                    </Form.Control>
                    <Form.Hint>
                      Any new role string the resolver should match on
                      (lowercase slug). Workflows look this up verbatim via{" "}
                      <code>getAiPlatformForRole</code>.
                    </Form.Hint>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            )}

            <Form.Field
              control={form.control}
              name="api_key"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional={isKeyless(providerType)}>API key</Form.Label>
                  <Form.Control>
                    <Input
                      {...field}
                      type="password"
                      placeholder="sk-…"
                      autoComplete="off"
                    />
                  </Form.Control>
                  <Form.Hint>
                    Stored encrypted via the encryption subscriber on save.
                  </Form.Hint>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />

            {providerType === "cloudflare" && (
              <Form.Field
                control={form.control}
                name="account_id"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Cloudflare account ID</Form.Label>
                    <Form.Control>
                      <Input
                        {...field}
                        placeholder="e.g. 9719d38e64dffe8fd6982afb3a7b25f6"
                      />
                    </Form.Control>
                    <Form.Hint>
                      Used to construct the base URL{" "}
                      <code>api.cloudflare.com/.../{`<account_id>`}/ai/v1</code>.
                    </Form.Hint>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            )}

            {(providerType === "vercel_ai_gateway" ||
              providerType === "custom") && (
              <Form.Field
                control={form.control}
                name="base_url"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Base URL</Form.Label>
                    <Form.Control>
                      <Input
                        {...field}
                        type="url"
                        placeholder="https://gateway.example.com/v1"
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            )}

            <Form.Field
              control={form.control}
              name="default_model"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional>Default model</Form.Label>
                  <Form.Control>
                    <Input
                      {...field}
                      placeholder={DEFAULT_MODEL_HINTS[providerType]}
                    />
                  </Form.Control>
                  <Form.Hint>
                    Optional. If empty, a provider-specific default is used.
                  </Form.Hint>
                  {cloudflareModelWarning && (
                    <Alert
                      variant="warning"
                      className="mt-2"
                      data-testid="cloudflare-model-warning"
                    >
                      {cloudflareModelWarning}
                    </Alert>
                  )}
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />

            <Form.Field
              control={form.control}
              name="is_default"
              render={({ field }) => (
                <Form.Item>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-col">
                      <Form.Label>Default for this role</Form.Label>
                      <Text size="small" className="text-ui-fg-subtle">
                        Only one platform per role should be default. The
                        runtime picks the default; other platforms are
                        available as alternatives.
                      </Text>
                    </div>
                    <Form.Control>
                      <Switch className="shrink-0"
                        checked={field.value === true}
                        onCheckedChange={(v: boolean) => field.onChange(v)}
                      />
                    </Form.Control>
                  </div>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
          </div>
        </RouteFocusModal.Body>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}
