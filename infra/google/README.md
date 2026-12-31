# Google Cloud での運用

本番ドメイン `martian-imperial-year-table.c4se.jp` は Firebase Hosting に切替濟みです。
Google Cloud プロジェクトは `c4se-197915`、Cloud Run のリージョンは `asia-northeast1` です。
AWS の資源と Route 53 は殘ってゐます。Cloud Run、Artifact Registry、外形監視と
一部の Monitoring 設定は OpenTofu で管理しています。UI・REST の可用性 SLO は各 99%、
rolling 30 日で本番に設定濟みです。設定適用から 30 日分の測定履歷がまだなく、SLO alert の
意圖的な異常・復舊通知も未檢證なので、SLO 値は外部報吿に使へません。
Google Cloud は本プロジェクトに月額 3,000 JPY の豫算を設定し、50・90・100% の
通知を確認濟みの Monitoring メール channel に送る設定です。豫算超過通知の實際の受信は
未檢證で、豫算は請求の上限ではありません。Firebase Hosting、獨自 domain、WIF/IAM 等の
管理範圍は決定しましたが、實際の import・plan・apply はまだ實施してゐません。UI のブラウザー操作と
監視自體の停止は監視してゐません。

初期設定 resource の管理範圍と安全な移行條件は[決定記錄](IAC-SCOPE.md)を參照してください。

## 構成

Firebase Hosting から Cloud Run の `martian-api` へ `/api/**`、`/graphql`、
`/mcp` を轉送します。殘りは SPA です。Cloud Run の URL は公開されるため、
Firebase Hosting を通らないアクセスも可能です。舊 AWS 環境の API Gateway の
流量制限と同等の制限はありません。最大インスタンス數は課金上限ではありません。
認証なし API の濫用對策と現時點の判斷は[記錄](ABUSE-CONTROLS.md)を參照してください。

リポジトリ直下の `firebase.json` のリージョンは `asia-northeast1` に固定されてゐます。
OpenTofu の `region` を變更する場合は同時に變更してください。

## 自動デプロイ

`main` への push と `main` 上の手動實行で GitHub Actions が本番にデプロイします。
GitHub の `production` environment を作成し、必要なら承認者を設定してください。
設定前に workflow を有效化すると失敗します。既存の OpenTofu state を使ひ、
別の state や新しいリソースを作らないでください。

GitHub Actions の `production` environment に以下を設定します。

| 種別     | 名前                             | 値                                           |
| -------- | -------------------------------- | -------------------------------------------- |
| variable | `GCP_WORKLOAD_IDENTITY_PROVIDER` | GitHub OIDC 用 provider の完全名             |
| variable | `GCP_DEPLOY_SERVICE_ACCOUNT`     | デプロイ用サービスアカウントのメールアドレス |
| variable | `TOFU_STATE_BUCKET`              | 既存 state バケット名                        |
| variable | `TOFU_STATE_PREFIX`              | 既存 state の prefix                         |
| secret   | `MONITORING_NOTIFICATION_EMAIL`  | 既存の通知先。異なる値では plan が停止する   |
| variable | `VITE_GA_MEASUREMENT_ID`         | 任意。未設定なら GA 無效                     |
| secret   | `MACKEREL_CLIENT_TOKEN`          | 任意。未設定なら browser trace 無效          |

Google Cloud 側で Workload Identity Federation を事前に作成し、GitHub の
`repository_id` と `repository_owner_id`、`ref == 'refs/heads/main'` を
attribute condition で制限します。`production` environment の利用も信賴條件に
含め、對應する principal にのみサービスアカウントの `workloadIdentityUser` を付與します。
デプロイアカウントには state バケットの讀み書き、Artifact Registry への push、
Cloud Run の更新、實行用サービスアカウントの使用、Hosting のデプロイ、
plan が參照する IAM・Monitoring 等の讀み取り權限が必要です。保持tagの付替へには
`artifactregistry.tags.delete` も必要です。[foundation IAM stack](foundation/README.md)で
repository単位のcustom roleとして付與します。權限は可能な限り資源單位で付與し、
固定鍵を GitHub に保存しないでください。

PR では OpenTofu の format・validate と plan 檢査の test を實行します。
deploy job は image を公開する前に、稼働中の digest を使ふ plan でインフラ差分を確認します。
手動適用が必要な差分があれば、新しい digest の公開と初囘スキャンの課金を避けられます。
公開後は新しい digest で plan を作り直し、Cloud Run の image 更新以外の資源變更を檢出すると
停止します。インフラ變更は別途 plan をレビューして手動適用します。
`infra/google/**` または `.github/workflows/on-push-main.yaml` のみを變更する push は
本番 deploy workflow を起動しません。
アプリケーションの變更も同時に含む push は通常どほり plan 檢査を通し、手動適用前の
インフラ差分が殘ってゐれば停止します。
自動デプロイは API を更新してから Hosting を更新し、最後に UI・REST・GraphQL を確認します。
API と UI は互換性を保つて更新してください。API 更新を開始した後に新しい commit が
push されても、同じ run は Hosting まで進みます。途中失敗時は兩者のバージョンが
異なる場合があり、GitHub の失敗通知とログを確認して手動で復舊してください。
自動ロールバックはしません。GitHub の通知を有效にしてください。
GitHub Actions は pending run を直列化しますが、古い pending run が置き換はる場合があります。
API と UI を同時に切り替へる仕組みではないため、互換性を壞す變更は先に兩版本に
對應する API を公開し、その後 UI を更新するなど複數回に分けてください。

Artifact Registry は 90 日超の image を削除し、直近 30 個と `keep-` で始まる tag の
image を保持する cleanup policy を定義します。長期保持が必要な運用中・復舊用の
digest には事前に `keep-` tag を附けてください。cleanup は非同期であり、容量の
卽時削減や永久保持を保證しません。この policy は初囘に手動で plan を確認して適用します。
自動 deploy は image 以外の差分を拒否するため、policy の未適用中は停止します。
main の deploy workflow は全 smoke check の成功後に、確認濟み current と直前の rollback digest の
keep tag を更新します。
tag 移動の規則は[image retention 記錄](IMAGE-RETENTION.md)にまとめています。

## イメージの脆弱性スキャン

本番 deploy workflow は公開前の API image を Grype でスキャンし、結果を GitHub Actions の
ログに出します。脆弱性の檢出は報吿し、スキャン自體が失敗した場合は公開を停止します。
手許で確認する場合は、Docker と [Grype](https://oss.anchore.com/docs/guides/vulnerability/getting-started/)
を使ひます。CI と同じ Linux amd64 のイメージをビルドして、公開前に檢査できます。

```sh
docker build --platform linux/amd64 -f Dockerfile.google -t martian-api:local .
grype docker:martian-api:local
```

稼働中のイメージを新しい脆弱性データベースで再檢査するには、Artifact Registry の讀み取り權限で
認證し、Cloud Run の稼働中 revision の digest を指定します。

```sh
gcloud auth configure-docker asia-northeast1-docker.pkg.dev
grype --platform linux/amd64 "registry:${IMAGE_REF}"
```

`IMAGE_REF` は Registry の完全なイメージ參照に `@sha256:…` を附けたものです。
Grype のスキャンに Google Cloud のスキャン課金は發生しません。
Artifact Registry の自動スキャンを停止する場合は、公開後に判明した脆弱性を
拾ふため、稼働中 digest の定期的な再スキャンが必要です。

## 手動デプロイ

GitHub Actions による AWS CDK の自動・手動デプロイ workflow は除去しました。
次の手順は本番を更新します。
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
後者には必要に應じて `VITE_MACKEREL_DEPLOYMENT_ENVIRONMENT` と
`VITE_MACKEREL_SERVICE_VERSION` も指定します。未指定なら各機能は無效になります。
`VITE_` の値は公開される JavaScript に埋め込まれるため、祕密鍵を指定しないでください。
本番の設定値は安全な管理場所から取得し、Git に記錄しないでください。

Hosting と Cloud Run のデプロイは別々です。互換性を考慮して順序を決め、問題があれば
それぞれ以前のリリースに戾します。state や認證情報、plan ファイルは公開しないでください。

## 新しい環境の初期設定

1. Google Cloud プロジェクト、課金、Firebase Hosting、必要な API を有效にします。
2. state 用の非公開 Cloud Storage バケットを別途作成し、バージョニングを有效にします。
3. `tofu init -backend-config="bucket=STATE_BUCKET" -backend-config="prefix=martian"` を實行します。
4. `terraform.tfvars.example` を `terraform.tfvars` に複製して編輯します。
   初囘は例のダミー digest のまま `tofu apply -target=google_artifact_registry_repository.api`
   でリポジトリを作成できます。target は初囘の準備にのみ使ひます。
5. `Dockerfile.google` をリポジトリのルートからビルドして公開し、實際の
   イメージ digest を設定して `tofu plan` と `tofu apply` を實行します。
6. ルートで `npm ci && npm run build` を實行し、同じディレクトリから
   `firebase deploy --only hosting --project PROJECT_ID` を實行します。

## DNS と監視

Route 53 の本番ドメインは Firebase Hosting の A レコードを向いてゐます。
Firebase の所有權確認 TXT と既存の Google サイト確認 TXT を維持してください。
DNS の管理先は舊 CDK app stack から分離した專用 OpenTofu stack `infra/aws/dns` と決定しましたが、
live record の inventory・import・state backend は未整備です。安全な引き繼ぎ順序は
[DNS handoff 手順](../aws/DNS-HANDOFF.md)を參照してください。
AWS の CDK 定義には舊 CloudFront 向けレコードが殘ってゐるため、
手動で CDK deploy を實行すると本番 DNS に影響するおそれがあります。
AWS の資源は切り戾し用に殘してをり、削除する前に依存關係を確認してください。

Cloud Monitoring には本番ドメインの UI と REST API を 5 分ごとに檢査する
uptime check とメール通知が設定されています。通知先へのメール到達は一時的な
uptime check・policy で確認しましたが、既存の UI・REST 各 policy 自體の障礙・復舊通知は
直接檢證してゐません。5 分閒、2 地點以上の checker が失敗した場合に通知する設定です。
これは可用性 SLO やブラウザー操作の合成監視とは異なります。

REST・GraphQL・MCP の既知の變換結果を手動で確認するには、リポジトリの
ルートで次を實行します（Node.js が必要です）。

```sh
node scripts/check-api-synthetic.mjs https://martian-imperial-year-table.c4se.jp
```

各 API に副作用のない POST を送り、それぞれ結果を表示します。いづれかが失敗
すると終了狀態 1、不正な引數なら 2 です。この script 自體の定期實行は設定してゐません。
REST・GraphQL・MCP の固定入力による變換確認は、別途 5 分ごとの uptime check と
通知を設定してゐます。畫面操作や監視自體の停止は檢知しません。

REST・GraphQL の固定日時の變換については、5 分ごとの POST uptime check と
既存メール宛の失敗通知を本番に適用し、設定と 6 地點の最新成功測定値を確認しました。
別途作成した一時 uptime check・policy の障礙・復舊メール受信を確認し、一時資源は
削除しました。通知經路は確認濟みですが、REST・GraphQL 各 policy 自體の障礙・復舊通知は
未檢證です。
各 check は HTTP 200 と
JSONPath の期待値を檢査します。GraphQL の
`errors` の有無を別途檢査するものではありません。

MCP 向けにも、固定入力を POST し SSE 應答に期待する變換結果の文字列があるかを
確認する uptime check と通知を本番に適用し、設定と 6 地點の成功測定値を確認しました。
policy 自體の障礙發生・復舊と、障礙・復舊メールの受信を確認しました。文字列照合は
JSON-RPC の id・error・isError を檢證せず、應答の空白や形式の變化で失敗し得ます。
手動 script の構造的な檢證より弱い監視です。ブラウザー操作や監視自體の停止は
檢査できません。新しい check の實行・通知は
費用や通知量に影響し得るため、適用前に plan と料金を確認してください。
6 地點・30 日の假定では 2 check 合計で約 103,680 回/月です。
[Monitoring の料金表](https://cloud.google.com/products/observability/pricing)では
uptime check はプロジェクト全體で月 100 萬回まで無料、それ以降は
1,000 回あたり $0.30 です。既存 check や他の利用、Cloud Run・Hosting 等の
費用もあり、これだけで請求額が無料になるとは限りません。MCP の追加 check も
同じ假定で約 51,840 回/月を加算します。

Cloud Run が 5 分閒に 1 件以上の 5xx を返した場合のアラートも本番に設定されています。
集計には遲延があり、
Firebase Hosting や DNS で失敗して Cloud Run に屆かないリクエスト、
HTTP 200 に含まれる GraphQL・MCP のエラーは檢知できません。
意圖的な HTTP 500 を送信し、5xx 指標・alert の發生と障礙メール受信、復舊後の
alert 終了と復舊メール受信を確認しました。通知されたら Cloud Run の request logs と
revision、uptime check を確認してください。

遲延 dashboard は OpenTofu で定義し、本番に適用しています。Cloud Monitoring の
`Martian latency` を開き、直近の負荷と障礙の時刻を確認します。Cloud Run の圖は
5 分ごとの revision・HTTP code ごとの p95 の最大値で、全リクエストを合はせた p95
ではありません。コンテナ內の處理時閒なので cold start や Hosting 側の遲延も含みません。
外形監視の圖は UI と REST それぞれについて、5 分閒の checker ごとの最大遲延の
うち最大値です。こちらも利用者全體の遲延ではありません。請求、アクセス數、
外形監視の失敗と照合し、遲延が續く場合は Cloud Run logs や revision を調べます。
データなしは高速・正常を意味しません。遲延の通知閾値はまだ設定してゐません。
可用性 SLO は下節のとほり本番に設定濟みです。

現行の Cloud Run `request_latencies` には `route` label が入ってゐません。直近30日の
5分集約では各窗の p95 最大値が高く、直近7日の10秒以上の2xx request log は30件すべて
`/mcp` で約31秒でした。`/mcp` は Streamable HTTP を使ふため、長い接續が service-wide p95 を
押し上げる可能性があります。REST・GraphQL・MCP の固定入力による外形監視の p95 は
0.55〜0.70秒でしたが、各checkの記錄窗は直近30日の期待値の43〜45%です。現狀はservice-wide
遲延alertを設定せず、route別指標と利用者向け latency objective を定めてから閾値を檢討します。

### UI・REST 可用性 SLO

SLO 集約器は `Dockerfile.slo` から作る專用イメージで、Cloud Run Job として
15 分ごとに實行します。10 分以上前に終了した UTC の 5 分窗を讀み、UI・REST
それぞれの 6 地點で各地點の最新測定値を一票として集約します。2 地點以上の失敗、
測定地點の缺損、同時刻の矛盾、想定外の地點數は不良窗とします。完全な測定値があり、
失敗が 0〜1 地點の場合だけ良好窗です。集約指標の缺損や不完全な入力は個別に通知します。
UI・REST は獨立して集約し、一方の讀み取り・書き込み失敗で他方を止めません。
兩方を試みた後、どちらかが失敗してゐれば Job は失敗 status を返します。失敗した service の
未記錄窗は次囘に再處理しますが、補完できるのは直近 24 時閒分までです。

Cloud Monitoring には UI と REST の各 99%、rolling 30 日、5 分窗の SLO を定義します。
SLO の窗データは適用後から蓄積されるため、最初の 30 日は十分な rolling history が
ありません。集約器が止まつた場合、復舊後は直近 24 時閒以內の未處理窗を補完します。
24 時閒を超える停止中の窗は補完できず、rolling SLO のデータ被覆に穴が殘ります。
2026-12-22 に本番へ適用し、06:00 UTC の初囘實行で UI・REST とも 05:50 UTC の
5 分窗について6地點すべての測定を讀み、完全・良好として記錄した。
30日分の履歷が蓄積するまでは、十分なrolling SLO値を評價できない。
OpenTofu は SLO service・SLO・metric descriptor・集約 Job・Scheduler・IAM・通知を
管理します。これらの追加・更新は自動 deploy plan checker が拒否するため、個別に
plan をレビューし手動適用してください。自動デプロイで許可する資源の範圍は變更しません。

初囘適用では `Cloud Scheduler API` も OpenTofu で有效化します。集約器イメージを
Artifact Registry に公開し、リポジトリ直下から、例へば次のやうに build します。
`Dockerfile.slo` は entrypoint と core module の兩方を `/app` に複寫し、build 中に
core module の import を檢證します。

```sh
gcloud auth configure-docker asia-northeast1-docker.pkg.dev --quiet
docker build --platform linux/amd64 -f Dockerfile.slo \
  -t asia-northeast1-docker.pkg.dev/PROJECT_ID/martian-api/slo-collector:VERSION .
grype docker:asia-northeast1-docker.pkg.dev/PROJECT_ID/martian-api/slo-collector:VERSION
docker push asia-northeast1-docker.pkg.dev/PROJECT_ID/martian-api/slo-collector:VERSION
gcloud artifacts docker images describe \
  asia-northeast1-docker.pkg.dev/PROJECT_ID/martian-api/slo-collector:VERSION \
  --project=PROJECT_ID --format='value(image_summary.digest)'
```

出力された digest を `sha256:...` の形で `infra/google/main.tf` の
`slo_collector_image_digest` に固定します。現在の digest はこの設定に記錄濟みです。
集約器 image の更新は API image の自動更新から獨立させ、個別 plan を確認して手動適用します。
專用の `martian-slo-collector` service account には Monitoring viewer と
metric writer、Scheduler の service account には Cloud Run Job invoker を付與するため、
初囘 apply では project IAM の變更を含めた plan をレビューします。Job は兩 uptime check の
ID を參照します。`selected_regions` の region 數と checker location 數は一致しません。
旣存設定の實測は6 checker locationでした。region pin 適用後の實際の數を確認し、
監視地點數を變更した場合は `EXPECTED_CHECKER_COUNT` も更新し、
手動 plan で Job を更新してください。

## 殘作業

移行の進捗と殘作業は [BACKLOG.md](BACKLOG.md) を參照し、作業時に更新してください。
state の保護狀態と非破壞の調査手順は [STATE-RECOVERY.md](STATE-RECOVERY.md) を參照してください。
