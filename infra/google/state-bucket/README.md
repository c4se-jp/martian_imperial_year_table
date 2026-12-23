# OpenTofu state bucket

This stack manages lifecycle retention for an existing state bucket. The bucket
name, state object prefix, and retention thresholds are supplied by an
operator-only variable file and are intentionally omitted from this repository.
Use a separate backend prefix so the bucket does not manage its own state object.
The file must provide `project_id`, `bucket_name`, `state_object_prefix`,
`backend_state_prefix`, `noncurrent_age_days`, `minimum_newer_versions`, and
`soft_delete_retention_seconds`. Start from `terraform.tfvars.example` and keep
the private variable file outside the repository. The backend prefix and the
state object prefix must not overlap; the stack rejects overlapping values.

The rule preserves the current object generation and applies asynchronously to
older versions. The existing soft-delete policy remains in place. This is a
retention limit for older generations, not a storage-cost ceiling.

## Import and inspect

Do not run this stack from the production deploy workflow. From a trusted
operator environment with Google credentials, set `STATE_BUCKET_NAME`,
`STATE_BUCKET_BACKEND_PREFIX`, and `STATE_BUCKET_VAR_FILE` to their private
values, then initialize, import, and inspect the plan:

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

The acceptable plan adds only the lifecycle rule in place. Stop if it proposes
bucket replacement, deletion, or changes to location, storage class, access,
versioning, or soft-delete settings. Review the full plan and obtain explicit
approval before apply. Never use `force_destroy` or remove the
`prevent_destroy` guard to solve an import or plan discrepancy.
