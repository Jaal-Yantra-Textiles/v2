/**
 * A small version of one of our own photos.
 *
 * Uploads are camera originals (3000 × 4000, megabytes each). The media host
 * resizes on request under `/cdn-cgi/image/`, the way the admin and the
 * WhatsApp sender already ask for it. Only that host does: any other address
 * comes back as it is. Kept to a few widths, so each photo is resized a few
 * times, not once per screen size.
 */
const RESIZING_HOSTS = new Set(["automatic.jaalyantra.com"])

export type PhotoWidth = 480 | 960 | 1600

export const smallPhoto = (url: string, width: PhotoWidth): string => {
  try {
    const u = new URL(url)
    if (!RESIZING_HOSTS.has(u.hostname) || u.pathname.startsWith("/cdn-cgi/") || /\.(svg|gif)$/i.test(u.pathname)) {
      return url
    }
    return `${u.origin}/cdn-cgi/image/width=${width},fit=scale-down,quality=75,format=auto${u.pathname}${u.search}`
  } catch {
    return url
  }
}
