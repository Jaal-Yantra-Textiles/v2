import { toNestErrors, validateFieldsNatively } from "@hookform/resolvers"
import type { zodResolver as UpstreamZodResolver } from "@hookform/resolvers/zod"
import { appendErrors, type FieldError, type FieldErrors } from "react-hook-form"

/**
 * 🔴 `@hookform/resolvers` 3.x with zod 4 — every failed form check was a
 * silent dead button.
 *
 * The 3.x adapter only treats a thrown error as a validation failure when it
 * has an `.errors` array (zod 3's shape). Zod 4's `ZodError` carries `.issues`
 * and no `.errors`, so the adapter RETHREW it: react-hook-form never got the
 * field errors, `handleSubmit` called neither callback, and the partner saw
 * nothing happen — no message, no request. Found on the quote form answering a
 * buying request (#2856); it hit every form in the app that validates.
 *
 * This is the same resolver, written against zod 4's `safeParse` so it never
 * relies on the error's shape. Upgrading the adapter instead needs
 * react-hook-form ≥ 7.55 under 124 forms — a bigger change than this bug.
 *
 * 🔑 Wired in by a Vite alias (`vite.config.mts`, used by dev, vitest and the
 * deployed `vite build`) on the exact id
 * `@hookform/resolvers/zod`, so the 124 call sites import it unchanged and
 * TypeScript still sees the upstream signature. It must therefore NEVER import
 * `@hookform/resolvers/zod` itself at runtime — the alias would point that back
 * here. The type-only import above is erased.
 */

type Issue = {
  code: string
  message: string
  path: PropertyKey[]
  errors?: Issue[][]
}

const toFieldErrors = (
  input: Issue[],
  validateAllFieldCriteria: boolean
): Record<string, FieldError> => {
  const issues = [...input]
  const errors: Record<string, FieldError> = {}

  while (issues.length) {
    const issue = issues.shift() as Issue
    const path = issue.path.map(String).join(".")

    // zod 4: a failed union nests each branch's issues; report the first, as
    // the 3.x adapter did with `unionErrors`.
    const unionFirst = issue.code === "invalid_union" ? issue.errors?.[0]?.[0] : undefined

    if (!errors[path]) {
      errors[path] = unionFirst
        ? { message: unionFirst.message, type: unionFirst.code }
        : { message: issue.message, type: issue.code }
    }

    if (validateAllFieldCriteria) {
      const types = errors[path].types
      const existing = types && types[issue.code]
      errors[path] = appendErrors(
        path,
        validateAllFieldCriteria,
        errors,
        issue.code,
        existing ? ([] as string[]).concat(existing as string[], issue.message) : issue.message
      ) as FieldError
    }
  }

  return errors
}

export const zodResolver = ((
  schema: any,
  schemaOptions?: any,
  resolverOptions: { mode?: "async" | "sync"; raw?: boolean } = {}
) =>
  async (values: any, _context: any, options: any) => {
    const result =
      resolverOptions.mode === "sync"
        ? schema.safeParse(values, schemaOptions)
        : await schema.safeParseAsync(values, schemaOptions)

    if (result.success) {
      if (options.shouldUseNativeValidation) {
        validateFieldsNatively({}, options)
      }
      return {
        errors: {} as FieldErrors,
        values: resolverOptions.raw ? values : result.data,
      }
    }

    return {
      values: {},
      errors: toNestErrors(
        toFieldErrors(
          result.error.issues as Issue[],
          !options.shouldUseNativeValidation && options.criteriaMode === "all"
        ),
        options
      ),
    }
  }) as unknown as typeof UpstreamZodResolver
