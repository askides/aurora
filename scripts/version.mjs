import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function setVersions(version, directory = process.cwd()) {
  if (!/^[1-9]\d*\.\d+\.\d+$/.test(version)) {
    throw new Error("Expected a stable release version starting at 1.0.0.");
  }

  const packages = JSON.parse(
    execFileSync(
      "pnpm",
      ["--recursive", "--include-workspace-root", "list", "--depth", "-1", "--json"],
      { cwd: directory, encoding: "utf8" },
    ),
  );

  const names = new Set(
    packages
      .map((pkg) => {
        return pkg.name;
      })
      .filter(Boolean),
  );

  for (const pkg of packages) {
    const path = resolve(pkg.path, "package.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));

    // apps/web is never published on its own, so it carries no version to bump.
    if (manifest.version === undefined) {
      continue;
    }

    manifest.version = version;

    for (const section of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        if (names.has(name) && !range.startsWith("workspace:")) {
          manifest[section][name] = `^${version}`;
        }
      }
    }

    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setVersions(process.argv[2]);
}
