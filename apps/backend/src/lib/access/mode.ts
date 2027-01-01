import { accessMode, type AccessMode } from "./areas"
import { isStoreInstance } from "../instance-profile"

/**
 * The mode that counts on THIS server. A partner's dedicated store instance
 * loads the `access` module (partner roles will live there), but the staff
 * guard does nothing on it yet, so it reads as "off" whatever
 * `ACCESS_ENFORCE` says: the screens and "what can I do" must say the same
 * thing the guard does.
 */
export const effectiveAccessMode = (): AccessMode => (isStoreInstance() ? "off" : accessMode())
