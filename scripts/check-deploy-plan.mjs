import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (plan.complete === false || plan.errored || plan.deferred_changes?.length ||
    !Array.isArray(plan.resource_changes)) {
  throw new Error("不完整な plan は適用できません");
}

// google provider の Cloud Run service で computed-only の屬性。
const computed = new Set([
  "conditions", "create_time", "creator", "delete_time", "effective_annotations", "effective_labels",
  "etag", "expire_time", "generation", "last_modifier", "latest_created_revision", "latest_ready_revision",
  "observed_generation", "reconciling", "terminal_condition", "terraform_labels", "traffic_statuses",
  "uid", "update_time", "uri", "urls", "build_config[].name", "multi_region_settings[].multi_region_id",
  "template[].containers[].build_info",
]);
const emptyNormalization = new Map([
  ["annotations", {}], ["labels", {}], ["custom_audiences", []],
  ["template[].annotations", {}], ["template[].labels", {}],
  ["template[].containers[].args", []], ["template[].containers[].command", []],
  ["template[].containers[].depends_on", []],
  ["template[].template[].containers[].args", []],
  ["template[].template[].containers[].command", []],
  ["template[].template[].containers[].depends_on", []],
]);

function normalize(value, path = "") {
  if (computed.has(path)) return undefined;
  if (value == null && emptyNormalization.has(path)) return emptyNormalization.get(path);
  if (Array.isArray(value)) return value.map((v) => normalize(v, `${path}[]`));
  if (value !== null && typeof value === "object") {
    const result = Object.fromEntries(Object.entries(value)
      .filter(([key]) => !computed.has(path ? `${path}.${key}` : key))
      .map(([key, v]) => [key, normalize(v, path ? `${path}.${key}` : key)]));
    for (const [key, defaultValue] of emptyNormalization) {
      const prefix = path ? `${path}.` : "";
      if (!key.startsWith(prefix)) continue;
      const child = key.slice(prefix.length);
      if (!child.includes(".") && !child.includes("[]") && !Object.hasOwn(result, child)) {
        result[child] = defaultValue;
      }
    }
    return result;
  }
  return value;
}

function normalizeGroupByFields(value) {
  if (Array.isArray(value)) return value.map(normalizeGroupByFields);
  if (value !== null && typeof value === "object") {
    const result = Object.fromEntries(Object.entries(value)
      .map(([key, v]) => [key, normalizeGroupByFields(v)]));
    if (Array.isArray(result.aggregations)) {
      result.aggregations = result.aggregations.map((aggregation) => ({
        ...aggregation,
        group_by_fields: aggregation.group_by_fields ?? [],
      }));
    }
    return result;
  }
  return value;
}

function rejectUnknown(value, path = "") {
  if (computed.has(path) || value === false || value == null) return;
  if (value === true) throw new Error(`未知の設定値: ${path}`);
  if (Array.isArray(value)) return value.forEach((v) => rejectUnknown(v, `${path}[]`));
  if (typeof value === "object") {
    return Object.entries(value).forEach(([key, v]) => rejectUnknown(v, path ? `${path}.${key}` : key));
  }
  throw new Error(`不正な unknown 値: ${path}`);
}

for (const drift of plan.resource_drift ?? []) {
  if (drift.mode === "data") continue;
  if (drift.type === "google_project_iam_member" && drift.mode === "managed" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // OpenTofu が IAM member の更新 drift を報告しても、refresh 後の plan が no-op なら適用を妨げない。
    const resource = plan.resource_changes.find(({ address }) => address === drift.address);
    if (resource && isDeepStrictEqual(resource.change.actions, ["no-op"]) &&
        isDeepStrictEqual(normalize(resource.change.after), normalize(drift.change.after))) continue;
  }
  if (drift.type === "google_monitoring_alert_policy" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // Monitoring が空 labels / group_by_fields を null から空集合に正規化する場合がある。
    const normalizeAlert = (value) => normalizeGroupByFields({
      ...value,
      user_labels: value.user_labels ?? {},
    });
    const before = normalizeAlert(drift.change.before);
    const after = normalizeAlert(drift.change.after);
    if (isDeepStrictEqual(before, after)) continue;
  }
  if (drift.type === "google_monitoring_uptime_check_config" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // 既定の全地點と空 user_labels は null または空の集合で返る。
    const normalizeUptime = (value) => ({
      ...value,
      selected_regions: value.selected_regions ?? [],
      user_labels: value.user_labels ?? {},
    });
    if (isDeepStrictEqual(normalizeUptime(drift.change.before), normalizeUptime(drift.change.after))) continue;
  }
  if (drift.address === "google_artifact_registry_repository.api" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // Artifact Registry が cleanup policy の順序を變へて返す場合がある。
    const normalizeRepository = ({ update_time: _updateTime, cleanup_policies, ...repository }) => ({
      ...repository,
      ...(cleanup_policies === undefined ? {} : {
        cleanup_policies: [...cleanup_policies].sort((a, b) => a.id.localeCompare(b.id)),
      }),
    });
    const before = normalizeRepository(drift.change.before);
    const after = normalizeRepository(drift.change.after);
    if (isDeepStrictEqual(before, after)) continue;
  }
  if (drift.address === "google_cloud_scheduler_job.slo_collector" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // Cloud Scheduler は未設定のheadersをnullから空mapに正規化する。
    const normalizeScheduler = (value) => ({
      ...value,
      http_target: (value.http_target ?? []).map((target) => ({
        ...target,
        headers: target.headers ?? {},
      })),
    });
    if (isDeepStrictEqual(
      normalizeScheduler(drift.change.before),
      normalizeScheduler(drift.change.after),
    )) continue;
  }
  if (drift.type === "google_monitoring_slo" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // Monitoring が空の user_labels をnullから空mapに正規化する場合がある。
    const normalizeSlo = (value) => ({ ...value, user_labels: value.user_labels ?? {} });
    if (isDeepStrictEqual(normalizeSlo(drift.change.before), normalizeSlo(drift.change.after))) continue;
  }
  if (drift.address === "google_cloud_run_v2_job.slo_collector" &&
      drift.type === "google_cloud_run_v2_job" &&
      drift.mode === "managed" &&
      isDeepStrictEqual(drift.change.actions, ["update"]) &&
      drift.change.before && drift.change.after) {
    // 定期實行の實行情報と未設定の空optional fieldだけを無視する。
    const withoutExecutionInfo = ({ execution_count: _count, latest_created_execution: _latest, ...config }) =>
      normalize(config);
    if (isDeepStrictEqual(
      withoutExecutionInfo(drift.change.before),
      withoutExecutionInfo(drift.change.after),
    )) continue;
  }
  if (drift.address !== "google_cloud_run_v2_service.api" ||
      !isDeepStrictEqual(normalize(drift.change.before), normalize(drift.change.after))) {
    throw new Error(`資源の drift を手動で確認してください: ${drift.address}`);
  }
}

for (const resource of plan.resource_changes) {
  const { actions, before, after, after_unknown: unknown } = resource.change;
  if (resource.mode === "data" || isDeepStrictEqual(actions, ["no-op"])) continue;
  if (resource.address !== "google_cloud_run_v2_service.api" || !isDeepStrictEqual(actions, ["update"])) {
    throw new Error(`image 以外の變更は手動で確認してください: ${resource.address} ${actions}`);
  }
  rejectUnknown(unknown);
  const oldValue = normalize(before);
  const newValue = normalize(after);
  const oldImage = oldValue?.template?.[0]?.containers?.[0]?.image;
  const newImage = newValue?.template?.[0]?.containers?.[0]?.image;
  if (typeof oldImage !== "string" || typeof newImage !== "string" || oldImage === newImage) {
    throw new Error("Cloud Run image の變更を確認できません");
  }
  delete oldValue.template[0].containers[0].image;
  delete newValue.template[0].containers[0].image;
  if (!isDeepStrictEqual(oldValue, newValue)) throw new Error("Cloud Run image 以外の設定が變更されます");
}
console.log("Cloud Run image 以外の變更はありません");
