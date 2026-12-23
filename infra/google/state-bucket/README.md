# OpenTofu state bucketの管理

このstackは、既存state bucketのlifecycleによる保持設定を管理します。bucket名、state
objectのprefix、保持条件は運用者専用の変数ファイルから渡し、公開repositoryには含めません。
stack自身のstateを保持対象にしないため、backendには別のprefixを指定してください。
変数ファイルには`project_id`、`bucket_name`、`state_object_prefix`、
`backend_state_prefix`、`noncurrent_age_days`、`minimum_newer_versions`、
`soft_delete_retention_seconds`を設定します。`terraform.tfvars.example`を雛形として使い、
実値を入れた変数ファイルはrepositoryの外に保管してください。backend prefixとstate
object prefixは互いに前方一致しない値にします。重なりがあればstackのplanが拒否されます。

lifecycle ruleは現行世代を保持し、古い世代に非同期で適用されます。soft deleteの保持期間も
設定で維持します。この保持条件は古い世代を削除する基準であり、保存容量や料金の上限では
ありません。

## importとplanの確認

本番deploy workflowからこのstackを実行しないでください。Google Cloudの認証を設定した
信頼できる運用環境で、`STATE_BUCKET_NAME`、`STATE_BUCKET_BACKEND_PREFIX`、
`STATE_BUCKET_VAR_FILE`に非公開の値を設定し、初期化・import・planを行います。

```sh
test -n "$STATE_BUCKET_NAME"
test -n "$STATE_BUCKET_BACKEND_PREFIX"
test -n "$STATE_BUCKET_VAR_FILE"

tofu -chdir=infra/google/state-bucket init -input=false \
  -backend-config="bucket=${STATE_BUCKET_NAME}" \
  -backend-config="prefix=${STATE_BUCKET_BACKEND_PREFIX}"

tofu -chdir=infra/google/state-bucket import -input=false \
  -var-file="$STATE_BUCKET_VAR_FILE" \
  -var="backend_state_prefix=${STATE_BUCKET_BACKEND_PREFIX}" \
  google_storage_bucket.state "$STATE_BUCKET_NAME"

tofu -chdir=infra/google/state-bucket plan -input=false \
  -var-file="$STATE_BUCKET_VAR_FILE" \
  -var="backend_state_prefix=${STATE_BUCKET_BACKEND_PREFIX}"
```

許容できるplanは、既存bucketにlifecycle ruleを追加する変更だけです。bucketの置換・削除、
location、storage class、access、versioning、soft deleteの設定変更がplanに含まれる場合は
停止してください。plan全体を確認し、明示的な承認を得てからapplyしてください。importや
planの不一致を解消するために`force_destroy`を使ったり、`prevent_destroy`を外したりしないで
ください。
