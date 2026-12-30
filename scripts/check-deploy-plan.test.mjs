import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function run(plan) {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-plan-"));
  try {
    const file = path.join(dir, "plan.json");
    writeFileSync(file, JSON.stringify(plan));
    return spawnSync(process.execPath, ["scripts/check-deploy-plan.mjs", file], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function plan(resourceChanges = [], resourceDrift = []) {
  return {
    format_version: "1.2",
    complete: true,
    resource_changes: resourceChanges,
    resource_drift: resourceDrift,
  };
}

function change(address, before, after, actions = ["update"]) {
  return { address, change: { actions, before, after, after_unknown: {} } };
}

const service = (image, timeout = "30s") => ({
  template: [{ containers: [{ image }], timeout }],
  uri: "https://example.com",
});

test("image の更新と no-op を許可する", () => {
  assert.equal(run(plan([
    change("google_cloud_run_v2_service.api", service("old"), service("new")),
    change("other", {}, {}, ["no-op"]),
  ])).status, 0);
});

test("image 以外の変更・replace・未知値を拒否する", () => {
  assert.notEqual(run(plan([change("other", {}, { value: 1 })])).status, 0);
  assert.notEqual(run(plan([change("google_cloud_run_v2_service.api", service("old"), service("new", "60s"))])).status, 0);
  assert.notEqual(run(plan([change("google_cloud_run_v2_service.api", service("old"), service("new"), ["delete", "create"])] )).status, 0);
  const unknown = change("google_cloud_run_v2_service.api", service("old"), service("new"));
  unknown.change.after_unknown = { template: [{ containers: [{ env: true }] }] };
  assert.notEqual(run(plan([unknown])).status, 0);
});

test("resource_drift は適用判定に使はず、resource_changes を判定する", () => {
  const arbitraryDrift = change("google_artifact_registry_repository.api",
    { cleanup_policies: [{ id: "a" }, { id: "b" }] },
    { cleanup_policies: [{ id: "b" }, { id: "a" }] });
  assert.equal(run(plan([], [arbitraryDrift])).status, 0);
  assert.notEqual(run(plan([change("other", {}, { value: 1 })], [arbitraryDrift])).status, 0);
});

test("drift の診斷ログには属性名だけを出し、値を出さない", () => {
  const drift = change("google_artifact_registry_repository.api",
    { cleanup_policies: [{ action: "old-secret-value" }] },
    { cleanup_policies: [{ action: "new-secret-value" }] });
  const result = run(plan([], [drift]));
  assert.equal(result.status, 0);
  assert.match(result.stderr, /cleanup_policies/);
  assert.doesNotMatch(result.stderr, /old-secret-value|new-secret-value/);
});

test("incomplete・未対応のplan形式は拒否する", () => {
  assert.notEqual(run({ ...plan(), format_version: "2.0" }).status, 0);
  for (const complete of [false, null, "false"]) {
    assert.notEqual(run({ ...plan(), complete }).status, 0);
  }
  const missingCompletion = plan();
  delete missingCompletion.complete;
  assert.equal(run(missingCompletion).status, 0);
});

test("fixture planを許可する", () => {
  const result = spawnSync(process.execPath,
    ["scripts/check-deploy-plan.mjs", "scripts/fixtures/cloud-run-image-plan.json"], { encoding: "utf8" });
  assert.equal(result.status, 0);
});

test("公開前plan・Grype scan・公開・公開後planの順序を確認する", () => {
  const workflow = readFileSync(".github/workflows/on-push-main.yaml", "utf8");
  const beforePublishPlan = workflow.indexOf("- name: image の公開前に OpenTofu の差分を確認する");
  const grypeScan = workflow.indexOf("- name: 公開前の API image を Grype でスキャンする");
  const publish = workflow.indexOf("- name: imageを公開する");
  const afterPublishPlan = workflow.indexOf("- name: OpenTofuのplanを確認して適用する");

  assert.ok(grypeScan >= 0 && grypeScan < publish, "Grype scan は image 公開より前であること");
  assert.ok(beforePublishPlan >= 0 && beforePublishPlan < publish, "公開前 plan は image 公開より前であること");
  assert.ok(publish >= 0 && publish < afterPublishPlan, "image 公開後に適用前 plan を作ること");
});
