import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function check(changes, drift = []) {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-plan-"));
  try {
    const file = path.join(dir, "plan.json");
    writeFileSync(file, JSON.stringify({ complete: true, resource_changes: changes, resource_drift: drift }));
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
  unknown.change.after_unknown = { template: [{ containers: [{ env: true }] }] };
  assert.notEqual(check([unknown]), 0);
  unknown.change.after_unknown = { labels: true };
  assert.notEqual(check([unknown]), 0);
});

test("data read と computed・空値正規化だけの drift を許可する", () => {
  const read = { mode: "data", ...change("data.test.example", null, {}, ["read"]) };
  const before = { ...service("old"), annotations: null, generation: 1 };
  const after = { ...service("old"), annotations: {}, generation: 2 };
  assert.equal(check([read], [change("google_cloud_run_v2_service.api", before, after)]), 0);
  const missing = service("old");
  assert.equal(check([], [change("google_cloud_run_v2_service.api", missing, { ...missing, labels: {} })]), 0);
  assert.notEqual(check([], [change("google_cloud_run_v2_service.api", missing, { ...missing, labels: { team: "a" } })]), 0);
  assert.notEqual(check([], [change("google_cloud_run_v2_service.api", service("old"), service("old", "60s"))]), 0);
  assert.notEqual(check([], [change("other", {}, { value: 1 })]), 0);
});

test("實際の plan から必要な差分を抽出・匿名化した fixture を許可する", () => {
  const result = spawnSync(process.execPath, ["scripts/check-deploy-plan.mjs", "scripts/fixtures/cloud-run-image-plan.json"]);
  assert.equal(result.status, 0);
});

test("公開前の plan と Grype scan を image 公開より先に實行する", () => {
  const workflow = readFileSync(".github/workflows/on-push-main.yaml", "utf8");
  const beforePublishPlan = workflow.indexOf("- name: image の公開前に OpenTofu の差分を確認する");
  const grypeScan = workflow.indexOf("- name: 公開前の API image を Grype でスキャンする");
  const publish = workflow.indexOf("- name: imageを公開する");
  const afterPublishPlan = workflow.indexOf("- name: OpenTofuのplanを確認して適用する");

  assert.ok(grypeScan >= 0 && grypeScan < publish, "Grype scan は image 公開より前であること");
  assert.ok(beforePublishPlan >= 0 && beforePublishPlan < publish, "公開前 plan は image 公開より前であること");
  assert.ok(publish >= 0 && publish < afterPublishPlan, "image 公開後に適用前 plan を作ること");
});

test("Artifact Registry の policy 順序と更新日時だけの drift を許可し、設定變更や削除は拒否する", () => {
  const address = "google_artifact_registry_repository.api";
  const before = {
    update_time: "old",
    cleanup_policies: [{ id: "delete-old", action: "DELETE" }, { id: "keep-recent", action: "KEEP" }],
  };
  const after = {
    update_time: "new",
    cleanup_policies: [{ id: "keep-recent", action: "KEEP" }, { id: "delete-old", action: "DELETE" }],
  };
  assert.equal(check([], [change(address, before, after)]), 0);
  assert.notEqual(check([], [change(address, before, {
    ...after,
    cleanup_policies: after.cleanup_policies.map((policy) =>
      policy.id === "keep-recent" ? { ...policy, action: "DELETE" } : policy),
  })]), 0);
  assert.notEqual(check([], [change(address, before, { ...after, cleanup_policies: [] })]), 0);
  assert.notEqual(check([], [change(address, before, null, ["delete"])]), 0);
  assert.notEqual(check([change(address, before, after)]), 0);
});

test("Monitoring alert の空 user_labels 正規化だけを許可する", () => {
  const address = "google_monitoring_alert_policy.cloud_run_5xx";
  const before = { user_labels: null, enabled: true, conditions: [{ threshold: 0 }] };
  const after = { ...before, user_labels: {} };
  const drift = (a, b, actions = ["update"]) => ({
    ...change(address, a, b, actions),
    type: "google_monitoring_alert_policy",
    mode: "managed",
  });
  assert.equal(check([], [drift(before, after)]), 0);
  assert.equal(check([], [drift({ enabled: true }, { enabled: true, user_labels: {} })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, enabled: false })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, user_labels: { team: "other" } })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, conditions: [{ threshold: 1 }] })]), 0);
  assert.notEqual(check([], [drift(before, null, ["delete"])]), 0);
  assert.notEqual(check([drift(before, after)]), 0);
});

test("uptime check の空 regions・user_labels 正規化だけを許可する", () => {
  const address = 'google_monitoring_uptime_check_config.conversion["rest"]';
  const before = { selected_regions: null, user_labels: null, period: "300s", http_check: [{ path: "/api" }] };
  const after = { ...before, selected_regions: [], user_labels: {} };
  const drift = (a, b, actions = ["update"]) => ({
    ...change(address, a, b, actions), type: "google_monitoring_uptime_check_config", mode: "managed",
  });
  assert.equal(check([], [drift(before, after)]), 0);
  assert.equal(check([], [drift({ period: "300s" }, { period: "300s", selected_regions: [], user_labels: {} })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, selected_regions: ["USA"] })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, user_labels: { team: "other" } })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, period: "60s" })]), 0);
  assert.notEqual(check([], [drift(before, { ...after, http_check: [{ path: "/other" }] })]), 0);
  assert.notEqual(check([], [drift(before, null, ["delete"])]), 0);
  assert.notEqual(check([drift(before, after)]), 0);
});

test("SLO Job の實行情報だけの drift を許可し、設定變更と削除を拒否する", () => {
  const address = "google_cloud_run_v2_job.slo_collector";
  const before = {
    execution_count: 0,
    latest_created_execution: null,
    template: [{ task_count: 1, parallelism: 1 }],
  };
  const after = {
    ...before,
    execution_count: 1,
    latest_created_execution: { name: "martian-slo-collector-00001" },
  };
  const drift = (resourceAddress, b, a, actions = ["update"]) => ({
    ...change(resourceAddress, b, a, actions),
    type: "google_cloud_run_v2_job",
    mode: "managed",
  });

  assert.equal(check([], [drift(address, before, after)]), 0);
  assert.notEqual(check([], [drift(address, before, { ...after, template: [{ task_count: 2 }] })]), 0);
  assert.notEqual(check([], [drift(address, before, null, ["delete"])]), 0);
  assert.notEqual(check([], [drift("google_cloud_run_v2_job.other", before, after)]), 0);

  assert.notEqual(check([change(address, before, after)]), 0);
  assert.notEqual(check([change(address, before, null, ["delete"])]), 0);
});
