/**
 * A link into a partner's store with JYT's referral code (#3062).
 * The backend sends the code only for dedicated stores; null leaves the link as is.
 */
export function withJytRef(url: string, ref?: string | null): string {
  if (!url || !ref) return url
  try {
    const u = new URL(url)
    u.searchParams.set("ref", ref)
    return u.toString()
  } catch {
    return url
  }
}
