/**
 * Where to send someone after they sign in, given an untrusted `?redirectTo`.
 *
 * Only a path on this origin is kept. Checking for a leading `/` is not enough:
 * `//evil.example` is a protocol-relative URL, and browsers read `/\evil.example`
 * the same way, so both pass that check and leave the site. Resolving the value
 * against a fixed origin and checking the origin survived catches every
 * spelling the URL parser itself accepts.
 */
export function safeRedirect(target: string | null | undefined, fallback = "/"): string {
  if (!target || !target.startsWith("/")) {
    return fallback;
  }

  const base = "http://aurora.invalid";

  try {
    const url = new URL(target, base);

    if (url.origin !== base) {
      return fallback;
    }

    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
