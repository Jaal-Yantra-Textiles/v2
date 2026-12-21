const UNIT_LABEL: Record<string, string> = {
  Meter: "metre",
  Yard: "yard",
  Kilogram: "kg",
  Gram: "g",
  Piece: "piece",
  Roll: "roll",
}

/** The material's unit in plain words ("metre", not "Meter"). */
export const incomingUnitLabel = (unit: string | null) => (unit && UNIT_LABEL[unit]) || "unit"
