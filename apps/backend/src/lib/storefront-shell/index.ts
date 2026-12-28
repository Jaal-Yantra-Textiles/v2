/**
 * Storefront shell core (#3033, slice 1).
 *
 * A partner store as a shell of typed elements, changed only through checked,
 * named operations. Pure functions and data; the only dependency is zod.
 *
 * NOTHING in this folder may import from Medusa, Node built-ins or the rest of
 * the backend: the same files are meant to be read by the storefront (a
 * separate repository and build) and the partner app. A test enforces it.
 */
export * from "./types"
export * from "./safe-values"
export * from "./free-layout"
export * from "./brand"
export * from "./styles"
export * from "./catalogue"
export * from "./errors"
export * from "./refs"
export * from "./validate"
export * from "./ops"
export * from "./legacy"
export * from "./migrate"
export * from "./versions"
export * from "./describe"
