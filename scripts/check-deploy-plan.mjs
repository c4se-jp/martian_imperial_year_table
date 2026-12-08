import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (plan.complete === false || plan.errored || plan.deferred_changes?.length || plan.resource_drift?.length ||
    !Array.isArray(plan.resource_changes)) {
  throw new Error("不完全な plan は適用できません");
}

for (const resource of plan.resource_changes) {
  const { actions, before, after, after_unknown: unknown } = resource.change;
  if (isDeepStrictEqual(actions, ["no-op"])) continue;
  if (resource.address !== "google_cloud_run_v2_service.api" || !isDeepStrictEqual(actions, ["update"])) {
    throw new Error(`image 以外の變更は手動で確認してください: ${resource.address} ${actions}`);
  }
  const oldImage = before?.template?.[0]?.containers?.[0]?.image;
  const newImage = after?.template?.[0]?.containers?.[0]?.image;
  if (typeof oldImage !== "string" || typeof newImage !== "string" || oldImage === newImage) {
    throw new Error("Cloud Run image の變更を確認できません");
  }
  const templateUnknown = unknown?.template?.[0];
  const containerUnknown = templateUnknown?.containers?.[0];
  const unknownConfigured = [
    unknown?.name, unknown?.location, unknown?.project, unknown?.ingress, unknown?.deletion_protection,
    templateUnknown?.service_account, templateUnknown?.max_instance_request_concurrency,
    templateUnknown?.timeout, templateUnknown?.scaling, containerUnknown?.image, containerUnknown?.resources,
  ];
  function containsUnknown(value) {
    return value === true || (value !== null && typeof value === "object" && Object.values(value).some(containsUnknown));
  }
  if (unknownConfigured.some(containsUnknown)) throw new Error("設定値が未知のため手動で確認してください");
  function removeComputed(value, unknownValue) {
    if (unknownValue === true) return undefined;
    if (Array.isArray(value)) return value.map((v, i) => removeComputed(v, unknownValue?.[i]));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value)
        .filter(([key]) => unknownValue?.[key] !== true)
        .map(([key, v]) => [key, removeComputed(v, unknownValue?.[key])]));
    }
    return value;
  }
  const oldValue = removeComputed(before, unknown);
  const newValue = removeComputed(after, unknown);
  if (!oldValue?.template?.[0]?.containers?.[0] || !newValue?.template?.[0]?.containers?.[0]) {
    throw new Error("Cloud Run の設定が未知のため手動で確認してください");
  }
  delete oldValue.template[0].containers[0].image;
  delete newValue.template[0].containers[0].image;
  if (!isDeepStrictEqual(oldValue, newValue)) throw new Error("Cloud Run image 以外の設定が變更されます");
}
console.log("Cloud Run image 以外の變更はありません");
