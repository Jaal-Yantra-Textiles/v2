import { CheckMini } from "@medusajs/icons"
import { Badge, Button, Heading, Skeleton, Text, clx } from "@medusajs/ui"

import { ColourPicker } from "../../../../../../../components/inputs/colour-picker"
import type { OptionPalette } from "../../../../../../../hooks/api/products"
import { findSharedOption } from "../../../../../../../lib/link-shared-options"

const hasSwatches = (palette: OptionPalette) =>
  palette.values.some((v) => !!v.hex)

type SharedOptionsPanelProps = {
  palettes: OptionPalette[]
  isPending: boolean
  usedTitles: string[]
  onUse: (palette: OptionPalette) => void
}

/**
 * The shared options (Colour, Size…) shown up front, so a partner starts from
 * the ready-made values instead of typing their own copy. Using one adds it as
 * an option row; the row then offers its values to pick from.
 */
export const SharedOptionsPanel = ({
  palettes,
  isPending,
  usedTitles,
  onUse,
}: SharedOptionsPanelProps) => {
  if (!isPending && !palettes.length) {
    return null
  }

  return (
    <div
      className="flex flex-col gap-y-3"
      data-testid="create-shared-options"
    >
      <div className="flex flex-col">
        <Heading level="h3">Shared options</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Ready-made options with their values. Pick one to use it on this
          product, then choose the values you make.
        </Text>
      </div>
      {isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <ul className="flex flex-col gap-y-2">
          {palettes.map((palette) => {
            const used = usedTitles.some(
              (title) => findSharedOption(title, [palette])?.id === palette.id
            )
            return (
              <li
                key={palette.id}
                className="bg-ui-bg-component shadow-elevation-card-rest flex items-center justify-between gap-x-4 rounded-lg px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-y-1.5">
                  <div className="flex items-center gap-x-2">
                    <Text size="small" weight="plus">
                      {palette.title}
                    </Text>
                    <Badge size="2xsmall" color="grey">
                      {palette.values.length} values
                    </Badge>
                  </div>
                  <ValuePreview palette={palette} />
                </div>
                <Button
                  type="button"
                  size="small"
                  variant="secondary"
                  disabled={used}
                  onClick={() => onUse(palette)}
                >
                  {used ? "Added" : "Use"}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const ValuePreview = ({ palette }: { palette: OptionPalette }) => {
  const shown = palette.values.slice(0, 12)
  const more = palette.values.length - shown.length

  if (hasSwatches(palette)) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        {shown.map((v) => (
          <span
            key={v.id}
            title={v.value}
            className="border-ui-border-base size-4 rounded-full border"
            style={{ backgroundColor: v.hex ?? "transparent" }}
          />
        ))}
        {more > 0 && (
          <Text size="xsmall" className="text-ui-fg-muted ml-1">
            +{more}
          </Text>
        )}
      </div>
    )
  }

  return (
    <Text size="small" className="text-ui-fg-subtle truncate">
      {shown.map((v) => v.value).join(", ")}
      {more > 0 ? ` +${more}` : ""}
    </Text>
  )
}

type SharedValuesPickerProps = {
  palette: OptionPalette
  value: string[]
  onChange: (value: string[]) => void
}

/**
 * Values for a shared option are PICKED, not typed: a typed value would not be
 * on the shared option, and the product would get a private copy instead.
 * Colour gets swatches; other shared options get plain toggles.
 */
export const SharedValuesPicker = ({
  palette,
  value,
  onChange,
}: SharedValuesPickerProps) => {
  if (hasSwatches(palette)) {
    return (
      <ColourPicker
        palette={palette.values}
        value={value}
        allowCustom={false}
        onChange={(entries) =>
          onChange(entries.map((e) => (typeof e === "string" ? e : e.value)))
        }
      />
    )
  }

  const selected = new Set(value.map((v) => v.toLowerCase()))
  const toggle = (name: string) =>
    onChange(
      selected.has(name.toLowerCase())
        ? value.filter((v) => v.toLowerCase() !== name.toLowerCase())
        : [...value, name]
    )

  return (
    <div className="flex flex-wrap gap-2">
      {palette.values.map((v) => {
        const isOn = selected.has(v.value.toLowerCase())
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={isOn}
            onClick={() => toggle(v.value)}
            className={clx(
              "txt-compact-small-plus flex items-center gap-x-1 rounded-full border px-3 py-1 transition-colors",
              isOn
                ? "border-ui-fg-interactive bg-ui-bg-interactive text-ui-fg-on-color"
                : "border-ui-border-base bg-ui-bg-field text-ui-fg-subtle hover:bg-ui-bg-field-hover"
            )}
          >
            {isOn && <CheckMini />}
            {v.value}
          </button>
        )
      })}
    </div>
  )
}
