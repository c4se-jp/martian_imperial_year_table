# Google Cloud での運用

本番ドメイン `martian-imperial-year-table.c4se.jp` は Firebase Hosting に切替濟みです。
Google Cloud プロジェクトは `c4se-197915`、Cloud Run のリージョンは `asia-northeast1` です。
AWS の資源と Route 53 は殘つてゐます。Google Cloud への自動デプロイはまだなく、
SLO、合成監視、請求アラート、初期設定の IaC も未實裝です。

## 構成

Firebase Hosting から Cloud Run の `martian-api` へ `/api/**`、`/graphql`、
`/mcp` を轉送します。殘りは SPA です。Cloud Run の URL は公開されるため、
Firebase Hosting を通らないアクセスも可能です。舊 AWS 環境の API Gateway の
流量制限と同等の制限はありません。最大インスタンス數は課金上限ではありません。

リポジトリ直下の `firebase.json` のリージョンは `asia-northeast1` に固定されてゐます。
OpenTofu の `region` を變更する場合は同時に變更してください。

## 手動デプロイ

GitHub Actions による AWS CDK の自動・手動デプロイ workflow は除去しました。
`main` への push では Google Cloud にもデプロイされません。次の手順は本番を更新します。
認證・權限、デプロイ先、變更內容を確認してから實行してください。

1. API の變更時は、`Dockerfile.google` をリポジトリのルートから `linux/amd64` 向けに
   ビルドし、Artifact Registry の `martian-api` に push します。
2. `infra/google/terraform.tfvars` の `api_image` を公開したイメージの digest に更新し、
   同ディレクトリで `tofu plan` を確認してから `tofu apply` を實行します。
   GCS backend の設定と Google Cloud の認證が必要です。
3. UI または Hosting 設定の變更時は、リポジトリのルートで `npm ci && npm run build`、
   續いて `firebase deploy --only hosting --project c4se-197915` を實行します。
4. 本番ドメインで UI、REST、GraphQL、MCP の動作を確認します。

UI の Google Analytics と Mackerel browser trace を使ふ場合は、build 前にそれぞれ
`VITE_GA_MEASUREMENT_ID`、`VITE_MACKEREL_CLIENT_TOKEN` を環境變數で指定します。
後者には必要に應じて `VITE_MACKEREL_DEPLOYMENT_ENVIRONMENT` と
`VITE_MACKEREL_SERVICE_VERSION` も指定します。未指定なら各機能は無効になります。
`VITE_` の値は公開される JavaScript に埋め込まれるため、祕密鍵を指定しないでください。
本番の設定値は安全な管理場所から取得し、Git に記錄しないでください。

Hosting と Cloud Run のデプロイは別々です。互換性を考慮して順序を決め、問題があれば
それぞれ以前のリリースに戻します。state や認證情報、plan ファイルは公開しないでください。

## 新しい環境の初期設定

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

## DNS と監視

Route 53 の本番ドメインは Firebase Hosting の A レコードを向いてゐます。
Firebase の所有權確認 TXT と既存の Google サイト確認 TXT を維持してください。
これらの DNS レコードは現時點では OpenTofu 管理外です。
AWS の CDK 定義には舊 CloudFront 向けレコードが殘つてゐるため、
手動で CDK deploy を實行すると本番 DNS に影響するおそれがあります。
AWS の資源は切り戻し用に殘しており、削除する前に依存關係を確認してください。

Cloud Monitoring には本番ドメインの UI と REST API を 5 分ごとに檢査する
uptime check とメール通知が設定されています。通知先と實際の通知を確認してください。
5 分間、2 地點以上の checker が失敗した場合に通知する設定です。
これらは SLO やブラウザー操作・MCP widget の合成監視と同等ではありません。

## 殘作業

- Firebase プロジェクトとサイト、ドメイン、API 有効化、CI の認證と權限を管理する。
- OpenTofu の plan/apply と Hosting デプロイの GitHub Actions を追加する。
- 外形監視からの SLO、監視缺損の通知、請求アラートを追加する。
- 現行 Canary 相當の畫面・REST・GraphQL・MCP・widget の合成監視を移植する。
- ChatGPT・Claude からの MCP ツール呼び出しと對應ホストでの widget を確認する。
- DNS の IaC 管理と、AWS 側の資源・デプロイ設定の整理を行ふ。
- 負荷、公開 API の濫用對策、Cloud Run の設定、運用費を實測する。
