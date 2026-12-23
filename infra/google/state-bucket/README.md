# OpenTofu state bucketの管理

このstackは、旣存state bucketのlifecycleによる保持設定を管理します。bucket名、state
objectのprefix、保持條件は運用者專用の變數ファイルから渡し、公開repositoryには含めません。
stack自身のstateを保持對象にしないため、backendには別のprefixを指定してください。
變數ファイルには`project_id`、`bucket_name`、`state_object_prefix`、
`backend_state_prefix`、`noncurrent_age_days`、`minimum_newer_versions`、
`soft_delete_retention_seconds`を設定します。`terraform.tfvars.example`を雛形として使い、
實値を入れた變數ファイルはrepositoryの外に保管してください。backend prefixとstate
object prefixは互いに前方一致しない値にします。重なりがあればstackのplanが拒否されます。

lifecycle ruleは現行世代を保持し、古い世代に非同期で適用されます。soft deleteの保持期閒も
設定で維持します。この保持條件は古い世代を削除する基準であり、保存容量や料金の上限では
ありません。

## 初回import・plan・apply

本番deploy workflowからこのstackを實行しないでください。Google Cloudの認證を設定した
信賴できる運用環境で、`STATE_BUCKET_NAME`、`STATE_BUCKET_BACKEND_PREFIX`、
`STATE_BUCKET_VAR_FILE`に非公開の値を設定してください。`STATE_BUCKET_VAR_FILE`には
`terraform.tfvars.example`を基に作成した、repository外の變數ファイルを指定します。
以下はrepository rootから、同じshell sessionで實行します。

まず、初回だけ旣存bucketをimportし、planを作成して内容を確認します。既にこのstackへ
import濟みの場合はimport commandを飛ばしてください。

```sh
set -eu
test -n "$STATE_BUCKET_NAME"
test -n "$STATE_BUCKET_BACKEND_PREFIX"
test -n "$STATE_BUCKET_VAR_FILE"

umask 077
STATE_BUCKET_TMP_DIR="$(mktemp -d)"
STATE_BUCKET_PLAN="${STATE_BUCKET_TMP_DIR}/state-bucket.tfplan"
trap 'rm -f -- "$STATE_BUCKET_PLAN"; rmdir -- "$STATE_BUCKET_TMP_DIR"' EXIT

cd infra/google/state-bucket

tofu init -input=false \
  -backend-config="bucket=${STATE_BUCKET_NAME}" \
  -backend-config="prefix=${STATE_BUCKET_BACKEND_PREFIX}"

tofu import -input=false \
  -var-file="$STATE_BUCKET_VAR_FILE" \
  -var="backend_state_prefix=${STATE_BUCKET_BACKEND_PREFIX}" \
  google_storage_bucket.state "$STATE_BUCKET_NAME"

tofu plan -input=false \
  -var-file="$STATE_BUCKET_VAR_FILE" \
  -var="backend_state_prefix=${STATE_BUCKET_BACKEND_PREFIX}" \
  -out="$STATE_BUCKET_PLAN"

tofu show "$STATE_BUCKET_PLAN"
```

planには秘密値が含まれる可能性があるため、運用環境内で確認し、出力を公開しないでください。
許容できるplanは旣存bucketにlifecycle ruleを追加する變更だけです。bucketの置換・削除、
location、storage class、access、versioning、soft deleteの設定變更が含まれる場合は停止します。
plan全體を確認し、明示的な承認を得た後、同じshell sessionで保存濟みplanをapplyします。

```sh
tofu apply -input=false "$STATE_BUCKET_PLAN"
```

shellを終了すると一時plan fileを削除します。importやplanの不一致を解消するために
`force_destroy`を使ったり、`prevent_destroy`を外したりしないでください。
