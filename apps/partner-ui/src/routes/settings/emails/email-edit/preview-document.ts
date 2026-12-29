/**
 * What the preview frame shows. The frame is sandboxed with no permissions, so
 * nothing in the email can run. On top of that:
 *  - only pictures and styles written in the email load, pictures over https;
 *  - no address of this page is sent with them;
 *  - a click on a link opens nothing (a new window is not allowed in the frame).
 */
const GUARD = [
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; form-action 'none'">`,
  `<meta name="referrer" content="no-referrer">`,
  `<base target="_blank">`,
].join("")

export const previewDocument = (html: string): string => {
  // First in the document, ahead of anything the email itself says.
  const doctype = html.match(/^\s*<!doctype[^>]*>/i)?.[0] ?? "<!DOCTYPE html>"
  return `${doctype}${GUARD}${html.replace(/^\s*<!doctype[^>]*>/i, "")}`
}
