import { BlockList, isIP } from "node:net";

/**
 * Traffic a site owner asked not to count: their office's addresses, their
 * staging checks, their admin pages. Matched at ingest and answered 204 with
 * nothing written, the same answer a crawler gets, so the page cannot tell it
 * was excluded.
 */

/**
 * One address or CIDR range per entry, IPv4 or IPv6. Built per request: a site
 * lists a handful, and `BlockList` is cheap next to the insert it saves.
 */
export function ipExcluded(ip: string, entries: readonly string[]): boolean {
  const family = isIP(ip);

  if (!family || entries.length === 0) {
    return false;
  }

  const list = new BlockList();

  for (const entry of entries) {
    const [address, prefix] = entry.split("/");
    const kind = isIP(address);

    if (!kind) {
      continue;
    }

    const type = kind === 6 ? "ipv6" : "ipv4";

    if (prefix === undefined) {
      list.addAddress(address, type);
    } else {
      const bits = Number(prefix);

      if (Number.isInteger(bits) && bits >= 0 && bits <= (kind === 6 ? 128 : 32)) {
        list.addSubnet(address, bits, type);
      }
    }
  }

  return list.check(ip, family === 6 ? "ipv6" : "ipv4");
}

/** `*` matches any run of characters, everything else is literal. */
function pattern(glob: string) {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");

  return new RegExp(`^${escaped}$`);
}

/**
 * One path pattern per entry: `/admin` is that page, `/admin/*` everything
 * under it, `*` anywhere. Matched against the path as the tracker reports it,
 * which is already normalised (no query, no trailing slash).
 */
export function pathExcluded(path: string, entries: readonly string[]): boolean {
  return entries.some((entry) => {
    // The tracker drops a trailing slash, so `/admin/` has to mean `/admin`.
    const glob = entry.length > 1 ? entry.replace(/\/+$/, "") : entry;

    return glob !== "" && pattern(glob).test(path);
  });
}

/**
 * A settings textarea as a clean list: one entry per line, trimmed, blank
 * lines and duplicates dropped, bounded so a pasted log file cannot become a
 * row the size of a document.
 */
export function entriesOf(text: string | null | undefined, max = 100): string[] {
  return [
    ...new Set(
      (text ?? "")
        .split(/[\r\n,]+/)
        .map((line) => {
          return line.trim().slice(0, 256);
        })
        .filter(Boolean),
    ),
  ].slice(0, max);
}

/** Entries that are not an address or a CIDR range, for the form to reject. */
export function invalidIps(entries: readonly string[]): string[] {
  return entries.filter((entry) => {
    const [address, prefix] = entry.split("/");
    const kind = isIP(address);

    if (!kind) {
      return true;
    }

    if (prefix === undefined) {
      return false;
    }

    const bits = Number(prefix);

    return !(Number.isInteger(bits) && bits >= 0 && bits <= (kind === 6 ? 128 : 32));
  });
}
