# Google Cloud 移行の準備

これは移行の初期案であり、本番切替用にはまだ完成してゐません。既存の AWS
デプロイは變更しません。SLO、合成監視、請求アラート、CI と初期設定の IaC は未實裝です。

## 構成

Firebase Hosting から Cloud Run の `martian-api` へ `/api/**`、`/graphql`、
`/mcp` を轉送します。殘りは SPA です。Cloud Run の URL は公開されるため、
Firebase Hosting を通らないアクセスも可能です。現行 API Gateway の流量制限と
同等の制限はありません。最大インスタンス數は課金上限ではありません。

リポジトリ直下の `firebase.json` のリージョンは `asia-northeast1` に固定されてゐます。
OpenTofu の `region` を變更する場合は同時に變更してください。

## 初期設定と試行

1. Google Cloud プロジェクト、課金、Firebase Hosting、必要な API を有効にします。
2. state 用の非公開 Cloud Storage バケットを別途作成し、バージョニングを有効にします。
3. `tofu init -backend-config="bucket=STATE_BUCKET" -backend-config="prefix=martian"` を實行します。
4. `terraform.tfvars.example` を `terraform.tfvars` に複製して編集します。
   初回は例のダミー digest のまま `tofu apply -target=google_artifact_registry_repository.api`
   でリポジトリを作成できます。target は初回の準備にのみ使ひます。
5. `Dockerfile.google` をリポジトリのルートからビルドして公開し、實際の
   イメージ digest を設定して `tofu plan` と `tofu apply` を實行します。
6. ルートで `npm ci && npm run build` を實行し、同じディレクトリから
   `firebase deploy --only hosting --project PROJECT_ID` を實行します。

メール通知先の確認、ブラウザー畫面、REST、GraphQL、ChatGPT と Claude による
MCP と widget を試驗用ドメインで確認してください。Firebase Hosting の
リクエスト制限や rewrite によるヘッダーの變化も確認が必要です。
本番 DNS を切り替へる前に切り戻し手順を用意してください。

## 殘作業

- Firebase プロジェクトとサイト、ドメイン、API 有効化、CI の認證と權限を管理する。
- OpenTofu の plan/apply と Hosting デプロイの GitHub Actions を追加する。
- 外形監視からの SLO、監視缺損の通知、請求アラートを追加する。
- 現行 Canary 相當の畫面・REST・GraphQL・MCP・widget の合成監視を移植する。
- 負荷、公開 API の濫用對策、Cloud Run の設定、運用費を實測する。
