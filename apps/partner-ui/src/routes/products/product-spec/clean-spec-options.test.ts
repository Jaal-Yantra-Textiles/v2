import { describe, expect, it } from "vitest"

import { savedOptionsForForm, withoutStoredColumns } from "./clean-spec-options"

const stored = {
  id: "psc_1",
  spec_id: "pspec_1",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  deleted_at: null,
}

describe("spec rows loaded into the form", () => {
  it("drops the stored columns and keeps everything else", () => {
    expect(withoutStoredColumns({ ...stored, name: "Indigo", hex_code: "#1F3A5F", order: 2 })).toEqual({
      name: "Indigo",
      hex_code: "#1F3A5F",
      order: 2,
    })
  })

  it("loads saved options in order, values included, prices kept", () => {
    const loaded = savedOptionsForForm([
      {
        ...stored,
        id: "pso_2",
        key: "border",
        label: "Border",
        order: 1,
        values: [{ ...stored, option_id: "pso_2", label: "Plain", order: 0 }],
      },
      {
        ...stored,
        id: "pso_1",
        key: "size",
        label: "Size",
        order: 0,
        variant_ids: ["variant_1"],
        values: [
          { ...stored, option_id: "pso_1", label: "King", order: 1, price_per_piece: 500, price_currency_code: "inr" },
          { ...stored, option_id: "pso_1", label: "Queen", order: 0 },
        ],
      },
    ] as any)
    expect(loaded.map((o) => o.key)).toEqual(["size", "border"])
    expect(loaded[0]).toEqual({
      key: "size",
      label: "Size",
      order: 0,
      variant_ids: ["variant_1"],
      values: [
        { label: "Queen", order: 0 },
        { label: "King", order: 1, price_per_piece: 500, price_currency_code: "inr" },
      ],
    })
  })

  it("no saved options → none in the form", () => {
    expect(savedOptionsForForm(undefined)).toEqual([])
  })
})
