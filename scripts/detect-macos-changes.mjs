import { execFileSync } from "node:child_process";

const { BASE_SHA, HEAD_SHA } = process.env;
if (!BASE_SHA || !HEAD_SHA) {
  throw new Error("BASE_SHA と HEAD_SHA が必要です。");
}

function git(args, options = {}) {
  return execFileSync("git", args, { encoding: "utf8", ...options });
}

function readJsonAt(ref, path) {
  return JSON.parse(git(["show", `${ref}:${path}`]));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, stable(value[key])]),
    );
  }
  return value;
}

function relevantRootManifest(manifest) {
  const dependencies = {};
  for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    for (const name of ["vite", "vitest"]) {
      if (manifest[section]?.[name] !== undefined) {
        dependencies[`${section}:${name}`] = manifest[section][name];
      }
    }
  }

  return {
    type: manifest.type,
    engines: manifest.engines,
    packageManager: manifest.packageManager,
    workspaces: manifest.workspaces,
    dependencies,
  };
}

function resolvePackageKey(packages, ownerKey, dependencyName) {
  const ownerParts = ownerKey === "" ? [] : ownerKey.split("/");
  for (let length = ownerParts.length; length >= 0; length -= 1) {
    const prefix = ownerParts.slice(0, length);
    const candidate = [...prefix, "node_modules", ...dependencyName.split("/")].join("/");
    if (Object.hasOwn(packages, candidate)) return candidate;
  }
  return undefined;
}

function requiredPeerDependencies(entry) {
  // optional peer は未使用の統合先なので、macOS test の判定から除く。
  return Object.keys(entry.peerDependencies ?? {}).filter(
    (name) => entry.peerDependenciesMeta?.[name]?.optional !== true,
  );
}

function relevantLockEntries(lock) {
  if (!lock.packages || !lock.packages[""]) {
    throw new Error("npm lockfile に packages[''] がありません。");
  }

  const entries = new Map();
  const pending = [];
  // macOS は bridge のbuildにVite、照合testにVitest、曆計算にworkspaceのruntime依存を使ふ。
  const root = lock.packages[""];
  const workspace = lock.packages["packages/imperial_calendar"];
  if (!workspace) {
    throw new Error("npm lockfile に imperial_calendar workspace がありません。");
  }

  entries.set("$lockfileVersion", lock.lockfileVersion);
  entries.set("$root-tools", {
    dependencies: Object.fromEntries(
      ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].flatMap((section) =>
        ["vite", "vitest"].filter((name) => root[section]?.[name] !== undefined)
          .map((name) => [`${section}:${name}`, root[section][name]]),
      ),
    ),
  });

  for (const name of ["vite", "vitest"]) {
    if (!["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
      .some((section) => root[section]?.[name] !== undefined)) {
      throw new Error(`root package の ${name} 依存關係が lockfile にありません。`);
    }
    const key = resolvePackageKey(lock.packages, "", name);
    if (!key) throw new Error(`lockfile から ${name} を解決できません。`);
    pending.push(key);
  }

  entries.set("$imperial-calendar-runtime", {
    type: workspace.type,
    dependencies: workspace.dependencies,
    optionalDependencies: workspace.optionalDependencies,
    peerDependencies: workspace.peerDependencies,
    peerDependenciesMeta: workspace.peerDependenciesMeta,
  });
  for (const section of ["dependencies", "optionalDependencies"]) {
    for (const name of Object.keys(workspace[section] ?? {})) {
      const key = resolvePackageKey(lock.packages, "packages/imperial_calendar", name);
      if (key) pending.push(key);
      else if (section === "dependencies") {
        throw new Error(`lockfile から imperial_calendar の ${name} 依存關係を解決できません。`);
      }
    }
  }
  for (const name of requiredPeerDependencies(workspace)) {
    const key = resolvePackageKey(lock.packages, "packages/imperial_calendar", name);
    if (key) pending.push(key);
    else throw new Error(`lockfile から imperial_calendar の必須peer ${name} を解決できません。`);
  }

  const visited = new Set();
  while (pending.length > 0) {
    const key = pending.pop();
    if (visited.has(key)) continue;
    visited.add(key);

    const entry = lock.packages[key];
    if (!entry) throw new Error(`lockfile に ${key} がありません。`);
    entries.set(key, entry);

    if (entry.link) {
      if (typeof entry.resolved !== "string" || !lock.packages[entry.resolved]) {
        throw new Error(`${key} の workspace link を解決できません。`);
      }
      pending.push(entry.resolved);
    }

    for (const section of ["dependencies", "optionalDependencies"]) {
      for (const name of Object.keys(entry[section] ?? {})) {
        const dependencyKey = resolvePackageKey(lock.packages, key, name);
        if (dependencyKey) pending.push(dependencyKey);
        else if (section === "dependencies") {
          throw new Error(`lockfile から ${key} の ${name} 依存關係を解決できません。`);
        }
      }
    }
    for (const name of requiredPeerDependencies(entry)) {
      const dependencyKey = resolvePackageKey(lock.packages, key, name);
      if (dependencyKey) pending.push(dependencyKey);
      else throw new Error(`lockfile から ${key} の必須peer ${name} を解決できません。`);
    }
  }

  return entries;
}

function lockfileAffectsMacOS(baseLock, headLock) {
  const before = relevantLockEntries(baseLock);
  const after = relevantLockEntries(headLock);
  const keys = new Set([...before.keys(), ...after.keys()]);
  for (const key of keys) {
    if (JSON.stringify(stable(before.get(key))) !== JSON.stringify(stable(after.get(key)))) {
      return true;
    }
  }
  return false;
}

const changedPaths = git(["diff", "--name-only", "--no-renames", "-z", `${BASE_SHA}...${HEAD_SHA}`], {
  encoding: "buffer",
}).toString("utf8").split("\0").filter(Boolean);

const testPaths = new Set([
  "macos/",
  "packages/imperial_calendar/",
  "packages/martian_ui/src/lib/conversion.ts",
  "packages/martian_ui/public/favicon.png",
  ".npmrc",
  "tsconfig.json",
  ".github/workflows/on-pull_request.yaml",
  "scripts/detect-macos-changes.mjs",
]);
const swiftConfigPaths = new Set([
  "macos/.swift-format",
  "macos/.swiftlint.yml",
  ".github/workflows/on-pull_request.yaml",
]);

let macosTests = changedPaths.some((path) =>
  [...testPaths].some((candidate) => candidate.endsWith("/") ? path.startsWith(candidate) : path === candidate),
);
const swiftLint = changedPaths.some((path) =>
  path.endsWith(".swift") || swiftConfigPaths.has(path),
);

if (!macosTests && changedPaths.includes("package.json")) {
  const before = readJsonAt(BASE_SHA, "package.json");
  const after = readJsonAt(HEAD_SHA, "package.json");
  macosTests = JSON.stringify(stable(relevantRootManifest(before))) !==
    JSON.stringify(stable(relevantRootManifest(after)));
}

if (!macosTests && changedPaths.includes("package-lock.json")) {
  try {
    macosTests = lockfileAffectsMacOS(
      readJsonAt(BASE_SHA, "package-lock.json"),
      readJsonAt(HEAD_SHA, "package-lock.json"),
    );
  } catch (error) {
    console.warn(`npm lockfile のmacOS依存を判定できません。macOS testを實行します: ${error.message}`);
    macosTests = true;
  }
}

console.log(`macos_tests=${macosTests}`);
console.log(`swift_lint=${swiftLint}`);
