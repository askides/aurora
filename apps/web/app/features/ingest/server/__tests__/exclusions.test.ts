import { describe, expect, it } from "vitest";
import { entriesOf, invalidIps, ipExcluded, pathExcluded } from "../exclusions.server";

describe("ipExcluded", () => {
  it("matches single addresses and ranges, in both families", () => {
    const list = ["203.0.113.7", "198.51.100.0/24", "2001:db8::/32"];

    expect(ipExcluded("203.0.113.7", list)).toBe(true);
    expect(ipExcluded("198.51.100.200", list)).toBe(true);
    expect(ipExcluded("2001:db8:1::5", list)).toBe(true);
    expect(ipExcluded("203.0.113.8", list)).toBe(false);
    expect(ipExcluded("2001:db9::1", list)).toBe(false);
  });

  it("excludes nothing without an address to check, or with nothing listed", () => {
    expect(ipExcluded("", ["0.0.0.0/0"])).toBe(false);
    expect(ipExcluded("203.0.113.7", [])).toBe(false);
    expect(ipExcluded("203.0.113.7", ["nonsense", "203.0.113.0/99"])).toBe(false);
  });
});

describe("pathExcluded", () => {
  it("treats * as a wildcard and everything else literally", () => {
    const list = ["/admin/*", "/preview", "*.php"];

    expect(pathExcluded("/admin/users", list)).toBe(true);
    expect(pathExcluded("/preview", list)).toBe(true);
    expect(pathExcluded("/wp-login.php", list)).toBe(true);
    expect(pathExcluded("/preview/2", list)).toBe(false);
    expect(pathExcluded("/admin", list)).toBe(false);
    expect(pathExcluded("/a.b", ["/a?b"])).toBe(false);
  });

  it("reads a trailing slash the way the tracker reports paths", () => {
    expect(pathExcluded("/admin", ["/admin/"])).toBe(true);
    expect(pathExcluded("/", ["/"])).toBe(true);
  });
});

describe("settings input", () => {
  it("splits lines and commas, trims, and drops blanks and repeats", () => {
    expect(entriesOf(" 1.2.3.4 \n\n1.2.3.4, 5.6.7.8\r\n")).toEqual(["1.2.3.4", "5.6.7.8"]);
    expect(entriesOf(null)).toEqual([]);
  });

  it("names the entries that are not addresses or ranges", () => {
    expect(invalidIps(["1.2.3.4", "1.2.3.0/24", "::1", "office", "1.2.3.4/40"])).toEqual([
      "office",
      "1.2.3.4/40",
    ]);
  });
});
