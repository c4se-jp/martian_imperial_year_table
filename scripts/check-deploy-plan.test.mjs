import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function check(changes) {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-plan-"));
  try {
    const file = path.join(dir, "plan.json");
    writeFileSync(file, JSON.stringify({ complete: true, resource_changes: changes }));
    return spawnSync(process.execPath, ["scripts/check-deploy-plan.mjs", file]).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function change(address, before, after, actions = ["update"]) {
  return { address, change: { actions, before, after, after_unknown: { uri: true } } };
}

const service = (image, timeout = "30s") => ({
  template: [{ containers: [{ image }], timeout }],
  uri: "https://example.com",
});

test("image の更新と no-op を許可する", () => {
  assert.equal(check([change("google_cloud_run_v2_service.api", service("old"), service("new"))]), 0);
  assert.equal(check([change("other", {}, {}, ["no-op"])]), 0);
});

test("他の資源や設定の變更を拒否する", () => {
  assert.notEqual(check([change("other", {}, {})]), 0);
  assert.notEqual(check([change("google_cloud_run_v2_service.api", service("old"), service("new", "60s"))]), 0);
  assert.notEqual(check([change("google_cloud_run_v2_service.api", service("old"), service("new"), ["delete", "create"])]), 0);
  const unknown = change("google_cloud_run_v2_service.api", service("old"), service("new"));
  unknown.change.after_unknown = { template: [{ timeout: true }] };
  assert.notEqual(check([unknown]), 0);
});
