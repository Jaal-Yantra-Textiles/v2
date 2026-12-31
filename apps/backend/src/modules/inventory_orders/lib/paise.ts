/**
 * Money in whole paise. PURE.
 *
 * 21.35 × 10% is 2.135, which a computer holds as 2.13499…: rounded as rupees
 * it goes down for some amounts and up for others. In whole paise a half is a
 * real half, and always goes up.
 */

/** Rupees to whole paise. The 14 digits drop what multiplying two decimals leaves behind. */
export const paise = (rupees: number): number => Math.round(Number((rupees * 100).toPrecision(14)))

/** To the paisa, a half always up. */
export const r2 = (rupees: number): number => paise(rupees) / 100

/** A share of an amount in basis points, to the paisa. */
export const shareOf = (rupees: number, bps: number): number => Math.round((paise(rupees) * bps) / 10000) / 100
