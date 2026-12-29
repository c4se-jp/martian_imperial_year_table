# AWS から Google Cloud への移行 backlog

作業を進めるたびに該當項目と確認結果を更新する。完了は實際に檢證できた範圍に限る。
本番の削除・切替・權限變更は、個別の計劃と必要な承認を得てから行ふ。

## 完了濟み

- [x] 本番ドメインを Firebase Hosting に切り替へ、REST・GraphQL・MCP を Cloud Run で公開。
- [x] ブラウザーで變換、七曜表、月送り、SVG ダウンロードを確認。
- [x] ChatGPT・Claude から MCP のツール發見・呼び出しと `/mcp/` のリダイレクトを確認。
- [x] Workload Identity Federation とデプロイ用 IAM を設定し、GitHub Actions からの
      Cloud Run・Firebase Hosting 自動デプロイと smoke test の成功を確認。
- [x] 本番ドメインの UI・REST API 向け uptime check とアラートを設定。
- [x] Artifact Registry の cleanup policy を適用。

## 優先: 監視・SLO

- [x] Cloud Monitoring のメール通知先を、一時的な uptime check・policy の
      意圖的な失敗・復舊で檢證し、兩方のメール受信を確認。一時資源は削除。
      既存の各 uptime policy 自體の障礙・復舊通知を直接檢證したわけではない。
- [x] SLO 測定値の缺損と集約停止を檢知する alert を本番に適用。
- [x] UI と REST の可用性 SLO を設計・設定する。暫定目標は各 99%、過去 30 日。
      集約規則・5 分閒隔・缺損時の判定を決定し、OpenTofu 定義と專用集約器を追加。
      uptime check の4 regionを `USA`・`EUROPE`・`SOUTH_AMERICA`・`ASIA_PACIFIC` に固定。
      region數とchecker location數は一致せず、pin前の實測では6地點。適用後の初囘實行でも
      UI・RESTとも6/6地點を確認。今後の測定で異なれば `EXPECTED_CHECKER_COUNT` を更新する。
      6 地點のうち 2 地點以上の失敗を不良窗とし、6 地點の測定が揃はない窗も不良とする。
      10 分遲延後に集約し、UI・REST 各 99%、rolling 30 日の SLO とする。
      2026-12-22 05:33:52 UTC（14:33:52 JST）に既存 state に對する現行設定の plan を作成し、
      18 create・2 update・0 destroy を確認。2 update は UI・REST uptime check の region 指定。
      Cloud Scheduler API 有效化と project-level `roles/monitoring.viewer` /
      `roles/monitoring.metricWriter` を含むplanの承認を得て、2026-12-22に全資源を適用。
      初囘applyでSLO filterとJob memoryのAPI要件が不足してゐたため修正し、殘り5資源を再apply。
      最終適用は18 create・2 update・0 destroy。適用後のplanは變更なし。
      初囘の定期實行は2026-12-22 06:00 UTCに成功。UI・RESTとも5分窗を6/6地點で完全に讀み、goodを記錄。
      [最新plan](https://github.com/c4se-jp/martian_imperial_year_table/pull/698#issuecomment-7937012872)を參照。
      alertの意圖的な缺損・停止遷移とメール通知の檢證、30日分のcustom metric蓄積後の
      SLO値確認が殘る。集約器は 24 時閒以內の
      缺損窗を補完するが、それより長い停止では過去窗が缺けるため SLO 値の扱ひを記錄する。
      [SLO 調査メモ](SLO.md)に測定規則・實裝・制約を記錄。
      2026-12-21 の直近 30 日分讀み取りでは、UI・REST とも 6 地點あるが、
      各地點の記錄窗は 4,019〜4,023 / 8,640。最初の點は 12 月 7 日で、
      30 日分の履歷はまだない。各窗に複數點があるため、集約値を SLO の判定と
      みなすこともできない。詳細は [SLO 調査メモ](SLO.md)を參照。
      2026-12-28 の Monitoring API 讀み取りでは UI・REST の SLO service と
      各 99%、rolling 30 日の objective を確認。12 月21日の service 一覽は適用前の履歷であり、
      現在は2 service/2 SLOが存在する。30日分の測定履歷と alert 異常通知の檢證は殘る。
- [x] 本番のSLO alert設定をOpenTofu定義と讀み取りで照合する。
      2026-12-29 JST にUI・RESTの設定が定義と一致することを確認。
      異常遷移・復舊・メール受信の實動作は未確認。
- [ ] SLOの缺損入力・集約停止alertの意圖的な異常遷移と復舊、メール受信を確認し、
      外部報吿前の失敗閾値を判斷する。本番Schedulerの一時停止による試驗は、監視停止時閒と
      復舊方法を含む作業計劃を立てるまで未實施。實動作試驗後、通知とデータ補完を確認する。
- [ ] 變換畫面、七曜表、月送り、SVG ダウンロード、REST、GraphQL、MCP の
      合成監視と通知を用意する。通常の uptime check はブラウザー操作を檢證しない。
      REST・GraphQL・MCP の固定入力の變換檢查を手動實行できるやうにした。
      REST・GraphQL の POST uptime check と通知を本番に適用し、設定を確認。
      REST・GraphQL とも 6 地點の最新成功測定値を確認。
      各 policy 自體の障礙・復舊メールの直接檢證は未完了。
      MCP の SSE 應答向け定期檢查・通知を本番に適用し、設定を確認。
      6 地點の成功測定値を確認。意圖的な失敗で policy の OPEN と復舊後の CLOSED を確認。
      障礙・復舊メールの受信も確認。
      監視停止檢知と畫面操作の監視は未設定。
- [x] Cloud Run の 5xx アラートを本番に適用し、有效な policy と通知チャネルの設定を確認。
- [x] Cloud Run の 5xx アラートの障礙・復舊通知を檢證する。
      意圖的な 500 を 1 件送信し、指標・アラート發生とメール受信を確認濟み。
      アラートが復舊して閉じたことと、復舊メールの受信も確認濟み。
- [x] コンテナ內 p95 と外形監視遲延の dashboard を OpenTofu で定義し、
      本番に適用。Cloud Monitoring の畫面と時系列の値を確認。
- [x] Cloud Run の service-wide p95 遲延 alert は現時點では設定しないと判斷。
      直近30日閒の5分集約 series は 5,821/8,640 窗あり、各窗の p95 最大値の95 percentileは
      32.8秒。metric の route label は空で、直近7日閒の10秒以上の2xx request log 30件は
      すべて `/mcp`、約31秒だった。REST・GraphQL・MCP の外形監視 p95 は 0.55〜0.70秒だが、
      直近30日の記錄窗は 3,715〜3,911/8,640。long-running MCP request を含む集約値から
      一般 request の妥當な閾値は決められない。path別の遲延指標と latency objective を
      定めた後に再檢討する。

監視結果缺損について、Google の metric-absence の說明は uptime check の
`check_passed` に metric-absence を使はないよう案內してゐる。監視停止を見逃さない
ための別の heartbeat と、その heartbeat 自體の缺損檢知を檢討する。

## DNS と IaC

- [x] 本番 Route 53 レコードの IaC 管理先と、安全な管理引き繼ぎ手順を決める。
      Route 53 を authoritative DNS として維持し、active record は舊 CDK app stack から分離した
      專用 OpenTofu stack `infra/aws/dns` で管理する方針を決定。import 前の inventory、CDK retain・
      detach、OpenTofu import/no-op plan、DNS/TXT 確認の順序を[手順書](../aws/DNS-HANDOFF.md)に記錄。
      live zone/state backend の準備と引き繼ぎ作業は、舊 CDK DNS 定義の安全な整理項目で實行する。
- [ ] 舊 AWS CDK の CloudFront 向け DNS 定義を安全に整理する。
      CDK deploy や stack 削除で本番 DNS を消去・上書きしないことを確認する。
      2026-12-28 に source を確認し、CDK が本番 hostname の A/AAAA を CloudFront alias として
      定義し、README に一般的な `cdk deploy` 手順があった。record resource に
      `RemovalPolicy.RETAIN` を追加し、README は適用・現狀確認まで deploy/destroy を
      禁止する說明に更新。AWS CLI は credentials がなく、Route 53・CloudFormation の實態、
      change set、Retention policy の適用は未確認。safe detach と DNS IaC の引き繼ぎは未完了。
- [x] Firebase 所有權確認 TXT と既存の Google サイト確認 TXT を維持する。
      2026-12-28 に public DNS resolver `8.8.8.8` で `martian-imperial-year-table.c4se.jp` の TXT を讀み、
      `hosting-site` と `google-site-verification` を確認。値は記錄せず、DNS 變更なし。
- [x] Firebase Hosting、獨自ドメイン、必要な API、CI 用 WIF・IAM の IaC 管理範圍を決める。
      stack ごとの責務、DNS の所有分界、API 有效化、WIF/IAM の移行條件を
      [決定記錄](IAC-SCOPE.md)に記錄。實際の resource・DNS・IAM・state は變更してゐない。
- [x] state bucketのlifecycle保持ルールを專用OpenTofu stackに定義し、`prevent_destroy`を設定。PR CIのfmt/init/validate成功を確認。
- [x] 本番 state bucket の lifecycle 保持設定と專用 stack state の一致を確認する。
      2026-12-28 に versioning 有效・7 日 soft delete・noncurrent 化後 90 日かつ
      新しい世代が 10 個以上の lifecycle 條件を確認。專用 stack の state に resource があり、
      90/10/604800 を CLI 變數で渡した OpenTofu plan は no-op。Cloud Audit Log には 2026-12-22 15:05 UTC の
      Terraform user agent による bucket update が記錄されてゐる。
      PR #701 作成（15:50 UTC）より前の更新だが、監査 event に request detail がなく、
      この更新が lifecycle rule を設定したものかは斷定できない。現在の設定と state は一致し、再 apply は不要。
- [x] 本番 state bucket・project の直接 IAM binding を讀み、公開 member がないことを確認。
      2026-12-28 に bucket/project とも `allUsers`・`allAuthenticatedUsers` の直接付與なしを確認。
      project に folder・organization の親 resource はない。
- [x] state bucketのIAMをread-onlyで棚卸しする。
      2026-12-29 JST にIAM policyと利用可能な監査情報を確認したが、principalの未使用は判斷できなかった。
      identity-level detailsは公開repositoryに記錄せず、IAMは變更してゐない。
- [ ] state bucketのeffective principalの必要性を確認し、權限を最小化する。
      principalの利用目的と必要なaccessを確認してから變更可否を決める。手順は[STATE-RECOVERY.md](STATE-RECOVERY.md)を參照。
- [x] state bucket stackのoperator-only 變數fileを現行設定に合はせて整備する。
      以前のfileはprefix・保持値が未設定で、file單獨のplanがvalidation errorになってゐた。
      2026-12-29 JST に bucket metadata と object 名から實値を確認してignored fileをmode 0600に修正し、
      一時OpenTofu data/cacheでfile單獨のread-only planがno-opとなることを確認した。
      applyやbucket設定變更はしてゐない。
      實値はpublic repositoryに記錄しない。
- [x] production state と分離した dummy state・一時 GCS bucket でgeneration復元とstale preconditionを確認する。
      2026-12-29 JST に `terraform_data` のみを使ふ隔離 OpenTofu configuration からstateを作成し、
      versioningを有效にした隔離bucketへ2世代を保存。古い世代をgeneration指定で讀み、
      現行generationとの一致條件を附けて復元できること、
      古いgenerationを使ふ stale precondition が拒否されることを確認した。dummy objectの世代は
      `1798513282173156`・`1798513284209498`・復元後の`1798513287009981`。
      演習用objectの全世代と一時bucketは削除濟み。production state・bucket・resourceは使用・變更してゐない。
- [x] 隔離演習用のTerraform configurationでgeneration復元後のplan差分を確認する。
      2026-12-29 JST に古いstateを復元した後のplanが、隔離 `terraform_data` 1件のupdateのみであることを確認。
      planにCloud API resourceの變更は含まれず、演習用bucketは終了後に削除した。
      手順は[STATE-RECOVERY.md](STATE-RECOVERY.md)を參照。
- [ ] デプロイ用 IAM を實際に必要な權限に絞れるか確認する。
      2026-12-28 に resource-level IAM と workflow の操作を照合。2026-12-29 JST の read-only audit で
      project・resource scope の直接權限を workflow の操作と照合した。identity-level の割當先、role 名、
      scope の詳細は公開 repository に記錄しない。project scope の權限をさらに狹められるか、
      實際の必要權限を確認する作業が殘る。IAM は變更してゐない。

## 費用・濫用對策

- [ ] Google Cloud の豫算アラート通知を檢證する。2026-12-21 に Cloud Billing Budget API
      を有效化して請求アカウントを確認し、既存豫算がないため、移行前の月額約 3,000 圓强を
      初期閾値として本プロジェクト向け月額 3,000 JPY の豫算を作成。現在の支出が 50・90・
      100% に達した際、確認濟みの Monitoring メール channel に通知する設定を再讀み取り。
      豫算超過通知の實際の受信は未檢證。豫算アラートは請求の上限ではない。
- [x] Cloud Run のリクエスト數・エラー・資源使用と Hosting の配信量を觀察する。
      2026-12-28 に Monitoring API で Cloud Run request / CPU / memory と Firebase Hosting egress 指標、
      resource labels と直近 data を再確認。5xx 以外の request / CPU / memory / Hosting 送信量は
      2026-12-28 14:55 UTC まで data があり、5xx series は直近 7 時閒に point がなかった。
      `infra/google/resource-usage.tf` に 5 分集約の request・5xx、CPU・memory p95、Hosting 送信量 dashboard を定義。
      2026-12-29 JST に operator が旣存 state へ適用。Cloud Monitoring API の read-only describe で
      `Martian resource usage` と Cloud Run request / 5xx、CPU / memory、Firebase Hosting sent bytes の
      3 widget を確認。5xx に point がない場合は series が空になる。表示定義を確認し、IAM や state は變更してゐない。
- [x] 認證なし API と Cloud Run の直接 URL を含む濫用對策を決める。
      公開 API は認證なしのまま維持し、Cloud Run の最大2 instance・concurrency 20 を容量制禦として
      使ふが、rate limit / 課金上限とはみなさない。instance-local limiter は全 ingress で一貫せず、
      認証は外部 MCP client を含む公開利用を壞すため現時點では追加しない。5xx alert・合成監視と
      請求/配信量の確認を繼續し、shared limiter または全 ingress を覆ふ edge 制御は急增・濫用時に
      再評價する。2026-12-28 の公開 endpoint と Monitoring 指標の讀み取り結果・制約を
      [濫用對策の決定記錄](ABUSE-CONTROLS.md)に記錄。認證・rate limit・ingress は變更してゐない。
- [ ] Google Cloud と殘存 AWS の實費を、移行前の月額 3,000 圓强と比較する。

## 切り戾し・AWS 資源の整理

- [x] 稼働中・切り戾し用の image digest の保持方針を決め、必要な `keep-` タグを付ける。
      Artifact Registry の keep policy と tag 移動の影響を確認。2026-12-28 に稼働中 revision 30 と
      直前の ready revision 29 に stable tag `keep-prod-current` / `keep-prod-rollback` を附け、digest と
      Cloud Run traffic 不變を再確認。main deploy workflow は全 smoke check 後に tag を更新し、
      再實行時は檢查濟み current を rollback 元として維持する。tag 更新と digest 再確認に失敗した場合の
      修復案內も追加。CI の確認は PR #717 に記錄。
      詳細は[image retention 記錄](IMAGE-RETENTION.md)を參照。
- [ ] Cloud Run と Firebase Hosting をそれぞれ以前の版本に戾す手順を檢證する。
- [ ] AWS を切り戾し先として保持する期限を決める。
- [ ] CloudFront、API Gateway、Lambda、S3、Secrets Manager、Synthetics Canary 等の
      依存・費用・保持データを確認し、Google Cloud 側の監視が整ってから停止・削除を判斷する。
- [x] Route 53 を本番 DNS として舊アプリ資源から區別する。
      2026-12-29 に 8.8.8.8 で `c4se.jp` の委任先が AWS DNS、サイトの A 應答が Firebase Hosting、
      AAAA 應答がないことを確認。CDK source の CloudFront alias record は Retain 設定附きで殘るが、
      現行の公開 DNS 應答とは異なる。AWS や DNS record は變更してゐない。
      現行 record inventory と CDK からの安全な detach は別項目で未完了。

## 後囘し

- [x] MCP widget を廢止。widget resource/tool metadata と專用 UI package・Storybook 生成物、build・同梱、
      ドキュメントを削除。`resources/list` が method not found となる test に更新し、
      MCP server は website URL と標準 tools を維持する。`dist/widget` は build・container・
      Lambda bundle に含めない。旣存 build artifact の誤配信を防ぐ Hosting/CDK の ignore は殘す。
      widget 實機檢證は行はない方針のとほり未實施。
- [x] GA script が讀み込まれてゐない可能性を調査。`main.tsx` は起動時に `setupGoogleAnalytics()` を呼び、build 時の measurement ID があれば `gtag.js` を非同期で插入する。2026-12-28 の production HTML は HTTP 200、配信 JS に measurement ID があり、實際の CSP も `www.googletagmanager.com` を許可するため、build 設定の缺落や CSP による沮止は認められない。browser での script request と GA 受信は直接確認してゐない。
      browser trace も `main.tsx` から初期化され、deploy workflow は任意の Mackerel client token を build に渡す。全 trace 送信は量が少ないとの判斷（commit `5a0bdd3`）が旣にある。要否は「GA と browser trace を任意設定のまま維持」とし、無效化・削除しない。Mackerel token の本番設定と trace 受信は確認してゐない。
- [ ] browser で `gtag.js` request と GA `page_view` の受信を確認する。Mackerel client token の本番設定と browser trace の受信も確認する。
- [x] production の CORS、OPTIONS、エラー應答、CSP を確認。`/graphql` の preflight は `204`
      で `POST`・`OPTIONS`、`Content-Type`、任意 origin を許可する。`/mcp` も `204` で必要な
      methods・MCP headers を許可し、session headers を公開する。`/api/**` の preflight は
      `404` で CORS なし。Web UI と API docs は Firebase Hosting の同一 origin を使ふため、
      REST は cross-origin browser access を提供しない判斷とした。これは認證や Cloud Run
      へのアクセス制限ではない。不正 JSON の REST・GraphQL request は production で
      `400 application/json` を返す。API tests は入力 error・未知の REST route を檢查する。
      SPA document の production CSP は `firebase.json` と一致し、GA script と Google /
      Mackerel への connect を許可する。Cloud Run の JSON error response は document 向け
      CSP を持たない。
