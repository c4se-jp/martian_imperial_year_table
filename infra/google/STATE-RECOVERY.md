# OpenTofu state の保護と復舊準備

state と plan には祕密情報が含まれる可能性がある。値や state 本體を公開 issue・PR・
ログへ貼らず、調査用の複製も同等に保護する。

## 構成管理

state bucket は [專用stack](state-bucket/README.md)で管理する。project ID、bucket名、
state object prefix、保持條件、soft delete期閒はoperator-onlyの變數ファイルから渡し、
公開repositoryには含めない。stackはbucketの誤削除を防ぎ、versioningとlifecycleを管理する。

過去世代の削除は非同期で進み、soft deleteの期閒を過ぎると復元できない。保持條件は容量や
請求の上限ではない。變數ファイルはcommitせず、planを確認してからapplyする。

## 非破壞の調査

1. 調査中は自動deployと手動applyを止め、進行中の操作とbackend lockを確認する。
   lockを勝手に解除しない。
2. 認証を確認し、privateな環境變數 `STATE_OBJECT_URI` に對象object URIを設定して世代一覽を得る。

   ```sh
   : "${STATE_OBJECT_URI:?Set the private state object URI}"
   gcloud storage ls --all-versions "$STATE_OBJECT_URI"
   ```

3. 調べる世代だけを權限を絞った一時領域に取得する。URIとgenerationはprivateな環境から渡す。

   ```sh
   umask 077
   STATE_DIR="$(mktemp -d)"
   : "${STATE_OBJECT_URI:?Set the private state object URI}"
   : "${STATE_GENERATION:?Set the selected generation}"
   gcloud storage cat "${STATE_OBJECT_URI}#${STATE_GENERATION}" \
     > "${STATE_DIR}/candidate.tfstate"
   ```

4. state JSONの構造だけを確認し、secretやresource値を出力しない。

   ```sh
   python3 - "${STATE_DIR}/candidate.tfstate" <<'PY'
   import json, sys
   with open(sys.argv[1], encoding="utf-8") as f:
       state = json.load(f)
   assert state.get("version") == 4
   assert isinstance(state.get("serial"), int)
   assert state.get("lineage")
   assert isinstance(state.get("resources"), list)
   print("state structure valid", "serial", state["serial"],
         "resources", len(state["resources"]))
   PY
   ```

5. 調査後、候補stateの保存が不要であることを確認してから、一時ファイルと空になった作業用directoryを削除する。

   ```sh
   rm -f -- "${STATE_DIR}/candidate.tfstate"
   rmdir -- "$STATE_DIR"
   ```

## 復元判斷

- 現行stateと候補のlineage・serial、實resource、deploy履歷を比較する。stateの復元だけでは
  Cloud Runなどの實resourceは戾らず、後續planに差分が出る可能性がある。
- backend・workspace、同時書き込み防止、現行stateの保全、generation precondition、
  復元後planを確認し、手順と候補を承認してから實行する。
- bucket自體が削除された場合は、Object Versioningでは復舊できない。
  [Soft-deleted bucketの復元手順](https://cloud.google.com/storage/docs/use-soft-deleted-buckets)を確認する。
- state objectのgeneration復元とbucket自體の復元は別の操作である。

## 隔離演習

復元手順を確認する際は、production bucketから分離した一時bucketとdummy stateを使ふ。
古いgenerationの復元、復元後planの差分、古いgeneration preconditionによる競合拒否を確認する。
production stateやresourceを演習に使わない。

Cloud Storage のgeneration復元、復元後plan、競合拒否は、次の手順で確認できる。bucket名は
一時用の一意な名前を指定し、`PROJECT_ID`・`REGION` はprivateな環境から渡す。OpenTofuの
`terraform_data` resourceだけを使ひ、Cloud resourceは作成しない。soft deleteを無效にし、
演習後はobjectの全世代とbucketを削除する。

實行には `gcloud` CLI、OpenTofu、Python 3、`cmp`、`grep` が必要。gcloudは指定projectで
一時bucketの作成・versioning更新・削除とobjectの讀み書きができる權限で認證する。
`RECOVERY_BUCKET` は旣存bucketと重ならない一意な名前を使ふ。全體をsubshellで實行するため、
貼り付け時の `exit` は呼び出し元shellを終了しない。

```sh
(
set -eu
: "${PROJECT_ID:?Set the isolated test project}"
: "${REGION:?Set the test bucket region}"
: "${RECOVERY_BUCKET:?Set a unique temporary bucket name}"
STATE_DIR="$(mktemp -d)"
TOFU_DIR="${STATE_DIR}/tofu"
OBJECT="dummy/exercise.tfstate"
STATE_URI="gs://${RECOVERY_BUCKET}/${OBJECT}"
EXERCISE_ID="$(python3 -c 'import secrets; print(secrets.token_hex(6))')"
BUCKET_CREATED=0

cleanup() {
  cleanup_status=$?
  trap - EXIT
  set +e
  if [ "$BUCKET_CREATED" = 1 ]; then
    gcloud storage rm --quiet --all-versions "$STATE_URI" >/dev/null 2>&1
    gcloud storage buckets delete --quiet "gs://${RECOVERY_BUCKET}" >/dev/null 2>&1
    if gcloud storage buckets describe "gs://${RECOVERY_BUCKET}" >/dev/null 2>&1; then
      echo "cleanup incomplete; temporary bucket: ${RECOVERY_BUCKET}" >&2
      cleanup_status=1
    fi
  fi
  rm -rf -- "$STATE_DIR"
  exit "$cleanup_status"
}
trap cleanup EXIT

mkdir -p "$TOFU_DIR"
cat > "${TOFU_DIR}/main.tf" <<'TF'
resource "terraform_data" "exercise" {
  input = 101
}
TF
(
  cd "$TOFU_DIR"
  tofu init -backend=false -input=false
  tofu apply -auto-approve -input=false
  cp terraform.tfstate "${STATE_DIR}/v1.tfstate"
  cat > main.tf <<'TF'
resource "terraform_data" "exercise" {
  input = 102
}
TF
  tofu apply -auto-approve -input=false
  cp terraform.tfstate "${STATE_DIR}/v2.tfstate"
)

if gcloud storage buckets describe "gs://${RECOVERY_BUCKET}" >/dev/null 2>&1; then
  echo "temporary bucket already exists; choose another name" >&2
  exit 1
fi
if ! gcloud storage buckets create "gs://${RECOVERY_BUCKET}" \
  --project="$PROJECT_ID" --location="$REGION" \
  --uniform-bucket-level-access --public-access-prevention \
  --soft-delete-duration=0 \
  --labels="purpose=state-recovery-exercise,exercise_id=${EXERCISE_ID}"; then
  if [ "$(gcloud storage buckets describe "gs://${RECOVERY_BUCKET}" \
    --format='value(labels.exercise_id)' 2>/dev/null || true)" = "$EXERCISE_ID" ]; then
    BUCKET_CREATED=1
  fi
  exit 1
fi
BUCKET_CREATED=1
gcloud storage buckets update "gs://${RECOVERY_BUCKET}" --versioning

gcloud storage cp --if-generation-match=0 "${STATE_DIR}/v1.tfstate" "$STATE_URI"
V1_GENERATION="$(gcloud storage objects describe "$STATE_URI" \
  --format='value(generation)')"
gcloud storage cp --if-generation-match="$V1_GENERATION" \
  "${STATE_DIR}/v2.tfstate" "$STATE_URI"
V2_GENERATION="$(gcloud storage objects describe "$STATE_URI" \
  --format='value(generation)')"

# 古い世代を讀み、stateの構造とdummy resourceを檢證する。
gcloud storage cat "${STATE_URI}#${V1_GENERATION}" > "${STATE_DIR}/old.tfstate"
python3 - "${STATE_DIR}/old.tfstate" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    state = json.load(f)
assert state.get("version") == 4
assert any(r.get("type") == "terraform_data" for r in state.get("resources", []))
PY
# V2が現行であることを條件に、V1の內容を新しい現行世代として復元する。
gcloud storage cp --if-generation-match="$V2_GENERATION" \
  "${STATE_URI}#${V1_GENERATION}" "$STATE_URI"
gcloud storage cat "$STATE_URI" > "${TOFU_DIR}/terraform.tfstate"
cmp -s "${STATE_DIR}/old.tfstate" "${TOFU_DIR}/terraform.tfstate"
RESTORED_GENERATION="$(gcloud storage objects describe "$STATE_URI" \
  --format='value(generation)')"
printf 'dummy object generations: old=%s current-before-restore=%s restored=%s\n' \
  "$V1_GENERATION" "$V2_GENERATION" "$RESTORED_GENERATION"

# 古いstateに現在のconfigurationを適用した場合のplan差分を確認する。
(
  cd "$TOFU_DIR"
  tofu plan -refresh=false -input=false -out="${STATE_DIR}/recovery.plan"
  tofu show -json "${STATE_DIR}/recovery.plan" > "${STATE_DIR}/recovery-plan.json"
)
python3 - "${STATE_DIR}/recovery-plan.json" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    changes = json.load(f).get("resource_changes", [])
assert len(changes) == 1
assert changes[0].get("address") == "terraform_data.exercise"
assert changes[0].get("change", {}).get("actions") == ["update"]
PY

# 復元後の現行generationはV2と異なるため、この古い條件はHTTP 412となる。
ERROR_FILE="${STATE_DIR}/stale-error"
if gcloud storage cp --if-generation-match="$V2_GENERATION" \
  "${STATE_URI}#${V1_GENERATION}" "$STATE_URI" >"$ERROR_FILE" 2>&1; then
  echo "stale generation precondition unexpectedly succeeded" >&2
  exit 1
fi
grep -Eiq '412|precondition|conditionNotMet|condition not met' "$ERROR_FILE"
)
```

正常終了・失敗・中斷時にtrapで一時objectの全世代、bucket、local stateを削除する。
cleanupが失敗した場合は表示されたbucket名を使ひ、削除と不存在を手動で確認する。
production state・bucket・resourceを演習に使はない。
