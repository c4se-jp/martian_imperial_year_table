import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const detector = fileURLToPath(new URL("./detect-macos-changes.mjs", import.meta.url));

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function createFixture(updateLock) {
  const directory = mkdtempSync(path.join(tmpdir(), "macos-changes-"));
  const lock = {
    lockfileVersion: 3,
    packages: {
      "": {
        workspaces: ["packages/*"],
        devDependencies: { vite: "^1.0.0", vitest: "^1.0.0", typescript: "^1.0.0" },
      },
      "packages/imperial_calendar": {
        dependencies: { "@holiday-jp/holiday_jp": "^1.0.0" },
      },
      "node_modules/vite": { version: "1.0.0", dependencies: { "vite-runtime": "^1.0.0" } },
      "node_modules/vite-runtime": { version: "1.0.0" },
      "node_modules/vitest": { version: "1.0.0", peerDependencies: { vite: "*" } },
      "node_modules/@holiday-jp/holiday_jp": { version: "1.0.0" },
      "node_modules/typescript": { version: "1.0.0" },
      "node_modules/unrelated": { version: "1.0.0" },
    },
  };

  mkdirSync(path.join(directory, "packages/imperial_calendar"), { recursive: true });
  mkdirSync(path.join(directory, "scripts"), { recursive: true });
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({
    type: "module",
    workspaces: ["packages/*"],
    devDependencies: { vite: "^1.0.0", vitest: "^1.0.0", typescript: "^1.0.0" },
  }));
  writeFileSync(path.join(directory, "package-lock.json"), JSON.stringify(lock));
  writeFileSync(path.join(directory, "packages/imperial_calendar/package.json"), JSON.stringify({
    dependencies: { "@holiday-jp/holiday_jp": "^1.0.0" },
  }));

  git(directory, ["init", "--quiet", "--initial-branch=main"]);
  git(directory, ["config", "user.email", "ci@example.invalid"]);
  git(directory, ["config", "user.name", "CI"]);
  git(directory, ["config", "commit.gpgsign", "false"]);
  git(directory, ["config", "core.hooksPath", "/dev/null"]);
  git(directory, ["add", "."]);
  git(directory, ["commit", "--quiet", "-m", "base"]);
  const base = git(directory, ["rev-parse", "HEAD"]);

  updateLock(lock);
  writeFileSync(path.join(directory, "package-lock.json"), JSON.stringify(lock));
  git(directory, ["add", "package-lock.json"]);
  git(directory, ["commit", "--quiet", "-m", "update lockfile"]);
  const head = git(directory, ["rev-parse", "HEAD"]);

  return { directory, base, head };
}

function detect(directory, base, head) {
  return spawnSync(process.execPath, [detector], {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, BASE_SHA: base, HEAD_SHA: head },
  });
}

test("macOSに無關なlockfile更新ではtestを起動しない", () => {
  const fixture = createFixture((lock) => {
    lock.packages["node_modules/typescript"].version = "1.1.0";
    lock.packages["node_modules/unrelated"].version = "1.1.0";
  });
  try {
    const result = detect(fixture.directory, fixture.base, fixture.head);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /macos_tests=false/);
    assert.match(result.stdout, /swift_lint=false/);
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("macOSで使ふ依存のlockfile更新ではtestを起動する", () => {
  const fixture = createFixture((lock) => {
    lock.packages["node_modules/vite-runtime"].version = "1.1.0";
  });
  try {
    const result = detect(fixture.directory, fixture.base, fixture.head);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /macos_tests=true/);
    assert.match(result.stdout, /swift_lint=false/);
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("未知のlockfile構造ではtestを起動する", () => {
  const fixture = createFixture((lock) => {
    delete lock.packages["node_modules/vite"];
  });
  try {
    const result = detect(fixture.directory, fixture.base, fixture.head);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /macos_tests=true/);
    assert.match(result.stderr, /macOS testを實行します/);
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});
