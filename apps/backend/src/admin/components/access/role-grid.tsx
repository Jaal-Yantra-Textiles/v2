import { Text, clx } from "@medusajs/ui"

import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_HINTS,
  ACCESS_LEVEL_LABELS,
  type AccessAreaInfo,
  type AccessGrid,
  type AccessLevel,
} from "../../hooks/api/access"

/**
 * A role as a grid: one row per area, one column per level. Read-only when
 * `onChange` is left out.
 */
export const RoleGrid = ({
  areas,
  grid,
  onChange,
}: {
  areas: AccessAreaInfo[]
  grid: AccessGrid
  onChange?: (area: string, level: AccessLevel) => void
}) => (
  <div className="flex flex-col gap-y-3">
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-4">
      {ACCESS_LEVELS.map((level) => (
        <Text key={level} size="xsmall" className="text-ui-fg-subtle">
          <span className="text-ui-fg-base font-medium">{ACCESS_LEVEL_LABELS[level]}:</span> {ACCESS_LEVEL_HINTS[level]}
        </Text>
      ))}
    </div>
    <div className="border-ui-border-base overflow-hidden rounded-lg border">
      <table className="w-full text-left">
        <thead className="bg-ui-bg-subtle">
          <tr>
            <th className="px-3 py-2">
              <Text size="xsmall" weight="plus">Area</Text>
            </th>
            {ACCESS_LEVELS.map((level) => (
              <th key={level} className="w-20 px-2 py-2 text-center">
                <Text size="xsmall" weight="plus">{ACCESS_LEVEL_LABELS[level]}</Text>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {areas.map((area) => {
            const held = (grid[area.id] ?? "none") as AccessLevel
            return (
              <tr key={area.id} className="border-ui-border-base border-t">
                <td className="px-3 py-2">
                  <Text size="small" weight="plus">{area.label}</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">{area.hint}</Text>
                </td>
                {ACCESS_LEVELS.map((level) => (
                  <td key={level} className="px-2 py-2 text-center">
                    {onChange ? (
                      <input
                        type="radio"
                        className="accent-ui-fg-interactive size-4 cursor-pointer"
                        name={`area-${area.id}`}
                        aria-label={`${area.label}: ${ACCESS_LEVEL_LABELS[level]}`}
                        checked={held === level}
                        onChange={() => onChange(area.id, level)}
                      />
                    ) : (
                      <span
                        aria-label={held === level ? `${area.label}: ${ACCESS_LEVEL_LABELS[level]}` : undefined}
                        className={clx(
                          "inline-block size-2.5 rounded-full",
                          held === level ? "bg-ui-fg-interactive" : "bg-ui-border-base"
                        )}
                      />
                    )}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  </div>
)
