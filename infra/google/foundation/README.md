# Google Cloud foundation IAM

このstackはproduction deploy service accountにArtifact Registryのtag付替へ權限を付與します。
repository単位のcustom roleに `artifactregistry.tags.delete` のみを含め、imageのupload権限は
既存のArtifact Registry Writer bindingに任せます。

runtime stackとは別のstateを使ひます。初囘は既存のprivate state bucketに
`foundation/artifact-registry-tag-iam` prefixを指定してください。

```sh
tofu init -input=false -lockfile=readonly \
  -backend-config="bucket=STATE_BUCKET" \
  -backend-config="prefix=foundation/artifact-registry-tag-iam"
tofu plan -input=false \
  -var='project_id=PROJECT_ID' \
  -var='region=asia-northeast1' \
  -var='deploy_service_account=name@project.iam.gserviceaccount.com'
```

`deploy_service_account` には完全なservice account emailを指定します。

初囘applyはplanにcustom roleの作成とArtifact Registry repositoryへのmember bindingだけが
含まれることを確認してから實行します。既存stateへのimportは不要です。
