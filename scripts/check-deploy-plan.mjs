import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (!/^1\.\d+$/.test(plan.format_version ?? "") ||
    (plan.complete !== undefined && plan.complete !== true) || plan.errored || plan.deferred_changes?.length ||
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

function rejectUnknown(value, path = "") {
  if (computed.has(path) || value === false || value == null) return;
  if (value === true) throw new Error(`未知の設定値: ${path}`);
  if (Array.isArray(value)) return value.forEach((v) => rejectUnknown(v, `${path}[]`));
  if (typeof value === "object") {
    return Object.entries(value).forEach(([key, v]) => rejectUnknown(v, path ? `${path}.${key}` : key));
  }
  throw new Error(`不正な unknown 値: ${path}`);
}

function changedPaths(before, after, path = "") {
  if (isDeepStrictEqual(before, after)) return [];
  if (before !== null && after !== null &&
      typeof before === "object" && typeof after === "object" &&
      !Array.isArray(before) && !Array.isArray(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .flatMap((key) => changedPaths(before[key], after[key], path ? `${path}.${key}` : key));
  }
  return [path || "<root>"];
}

// resource_drift はrefreshで觀測した差分であり、applyする操作ではない。
// 何を觀測したかだけを値なしで記錄し、公開可否は resource_changes で判定する。
for (const drift of plan.resource_drift ?? []) {
  const paths = changedPaths(drift.change?.before, drift.change?.after);
  const summary = paths.length ? paths.slice(0, 20).join(", ") : "差分属性を特定できません";
  console.warn(`外部 drift (判定には使わない): ${drift.address ?? "unknown"}: ${summary}`);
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
