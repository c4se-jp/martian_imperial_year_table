# UI・REST 可用性 SLO の調査

## 目標と測定範圍

暫定目標は UI と REST それぞれ過去 30 日閒 99%。
30 日閒は 5 分窗 8,640 個で、1% は 86.4 窗、時閒換算で 7 時閒 12 分。
これは暫定目標であり、利用者への SLA や障礙を放置してよい時閒ではない。

既存の外形監視は本番ドメインへの UI `/` と REST
`/api/imperial-datetime/current` の HTTP 應答・文字列を確認する。
畫面操作や變換結果の正しさ、GraphQL・MCP は測定範圍外。
外形監視なので Cloud Run に屆く前の問題も含む一方、
測定地點からの到達性はすべての利用者の體驗を保證しない。

## 實測と制約

- 2026-12-21 UTC に Cloud Monitoring API の `projects/c4se-197915/services` を讀み取り、
  その時點でサービス一覽が空 (`{}`) であることを確認。これは適用前の履歷であり、
  現在の狀態ではない。
- 2026-12-28 に同 API を再讀みし、`Martian UI` と `Martian REST API` の 2 service と、
  各 service の `30-day availability` SLO を 1 件確認。objective は goal `0.99`、
  rolling period `2592000s` (30 日) で、2026-12-22 の apply 記錄と一致する。
  30 日分の測定履歷はまだ蓄積してゐないため、SLO 値は外部報吿に使へない。
- 2026-12-13 14:46 UTC から 2026-12-14 14:46 UTC の Monitoring API
  `check_passed` を讀み取り、UI と REST のそれぞれで 6 つの `checker_location` を確認。
  この期閒の返卻値に `false` はなかった。これは障礙時の判定を檢證したことにはならない。
- 設定の週期は 300 秒だが、讀み取った一部の系列には各週期內に 10 秒閒隔の
  複數點がある。點數をそのまま checker 數や試行囘數とみなさない。
  API のページ分割でも同一系列が複數に分かれ得る。
- 2026-12-20 15:15 UTC から 2026-12-21 15:15 UTC の `check_passed` を
  300 秒ごとに `ALIGN_FRACTION_TRUE` で集約して讀み取った。UI、REST、REST 變換、
  GraphQL 變換、MCP 變換の各 check で 6 地點それぞれ 288 窗があり、全窗の値が
  `1.0` だった。これは正常時の連續データの確認であり、障礙・缺損時の判定を
  檢證したものではない。集約値から元の點の到着時刻も分からない。
- 2026-11-21 15:15 UTC から 2026-12-21 15:15 UTC の UI・REST `check_passed` を
  全ページ讀み取り、300 秒ごとの `ALIGN_FRACTION_TRUE` を集計した。各 check は
  6 地點あるが、點が記錄されてゐる窗は地點ごとに 4,019〜4,023 個で、30 日分の
  8,640 窗に足りない。最初の點は 2026-12-07 16:05 または 16:10 UTC であり、
  それより前に 4,618〜4,619 窗が缺損してゐる。最初の點以降にも地點ごとに 0〜3 窗の
  缺損がある。全期閒を覆ふ 30 日の SLO を評價するだけの履歷はまだない。
  `fraction < 1` の窗は UI で 5、REST で 6 あった。各 5 分窗に複數の元の點があるため、
  これは「窗內に false の點が一つ以上あった」集計であり、窗の最終結果や SLO の bad
  判定とはみなさない。
- 2026-12-14 に過去の實データを試作品に通した。各 check について 6 地點、
  UTC で區切った連續 23 時閒・276 窗はすべて `good` だった。
  地點別に返卻された點を全て到着濟みと假定し、直近 10 分は集計から除外した。
  測定値の發生時刻は使ったが、到着時刻は取得してゐないため、締切の檢證ではない。
  1 窗あたりの全地點の點數は REST が 35〜37、UI が 32〜40 で變動した。
  この期閒には失敗點がなく、障礙・缺損時の實動作を立證するものではない。
- metric descriptor の `ingestDelay` は `35s` だった。API の說明では、
  この時閒より古い點は讀み取り可能であることが保證されるが、エラーによる
  データ損失は除く。個々の點の實測到着時刻ではなく、缺損を補償するものでもない。
  標本では地點により測定時刻が數分ずれ、窗の境界を跨ぎ得る。
  複數點が發生する理由と、それらが獨立した試行かどうかは未確定。
- [SLO API](https://cloud.google.com/monitoring/api/ref_v3/rest/v3/services.serviceLevelObjectives)
  の `goodBadMetricFilter` は窗內に `true` が一つでもあれば good。
  複數 checker の BOOL をそのまま渡すと、一地點の成功で他地點の失敗を隱し得る。
- 同 API の request-based ratio は DELTA または CUMULATIVE の數値系列を要求する。
  `check_passed` は BOOL の GAUGE なので直接は使へない。
- Cloud Run の request-based SLI は利用者數が少ないと標本が少なく、
  Hosting や Cloud Run の手前の障礙も測れない。UI・REST の外形可用性の代用にはしない。

## 決定した測定規則

UI・REST はそれぞれ 99%、過去 30 日、5 分窗の window-based SLO とする。
既存 uptime alert と同じく、6 地點中 2 地點以上で失敗した窗を不良とする。
この閾値は旣存 alert に合はせた暫定定義であり、運用側の確認までは外部向けのSLO報吿に使はない。
uptime check は `USA`・`EUROPE`・`SOUTH_AMERICA`・`ASIA_PACIFIC` の
region を明示し、Google の既定 region 集合の變更で地理的範圍が擴がらないやうにする。
`selected_regions` の enum 數は checker location の數ではない。[Google API の定義](https://github.com/googleapis/googleapis/blob/master/google/monitoring/v3/uptime.proto#L537-L542)
でも region により checker location 數が異なる。2026-12-21 の讀み取りでは、この check の
`checker_location` が UI・REST とも6地點あつたため、現行の `EXPECTED_CHECKER_COUNT` は6とする。
region pin 適用後に實際の checker 數を確認し、異なる場合はこの値も更新する。
各地點では窗內の最新測定點を一票とし、同一時刻に矛盾する點があればその窗は不良とする。
10 分以上前に終はった窗だけを讀み、遲延到着の餘裕を取る。測定時刻で
`[start, end)` の窗に分ける。
Cloud Monitoring API の讀み取り範圍は `(startTime, endTime]` のため、集約器は窗の開始より
1 ms 前から讀み、取得後に `[start, end)` で分類する。境界時刻の點は後續の窗だけに含める。

6 地點すべての値が一意に決まらない窗は成功率から除外せず、不良として記錄する。
測定値が缺けた窗や checker 數が 6 以外の窗も同じ扱ひにする。入力缺損は別の alert で
通知する。集約器は15分ごとに起動し、停止して指標が 30 分以上出ない場合は metric-absence alert で通知する。各起動で最大6個の5分窗を補完するため、通常時も全窗を記錄する。集約対象は終了から10分以上經過した窗に限るため、指標反映の遲れは最長でおよそ20分となる。
Job 復舊後は、最後に記錄した窗の次から順に未處理窗を補完する。古い point の書き込みと
再處理量を抑へるため、補完は直近 24 時閒に限る。それより長い停止では
古い窗を埋め直せず、30 日 SLO のデータ被覆に穴が殘る。停止アラートが出た場合は、
運用記錄に停止期閒を殘し、被覆不足のあいだ SLO 値を可用性の判定に使はない。
Monitoring API の應答に `executionErrors` または `unreachable` があれば、窗を書き込まず
集約を失敗させる。UI と REST は獨立して處理し、一方の讀み取り・書き込み失敗で
他方の集約を止めない。兩方を試みた後、どちらかが失敗してゐれば Job は失敗 status を返す。
失敗した service の窗は記錄されず、讀み取りが復舊すれば次の實行で再處理する。
再處理は各 service とも直近 24 時閒に限るため、それより長く失敗した service には
30 日 SLO の被覆缺損が殘る。

## 實裝

`slo-collector.mjs` は Cloud Run Job 用の集約器で、Monitoring API から UI・REST の
`check_passed` を讀み、Cloud Monitoring の BOOL custom metric を書く。
集約良好指標を SLO に、入力完全性指標を缺損通知に使ふ。
`Dockerfile.slo` で專用 image を作り、API image の自動更新から分離する。
`slo.tf` には 2 つの custom service と 99%・30 日 SLO、metric descriptor、15 分閒隔の
Cloud Scheduler、Cloud Run Job、實行用と起動用 service account、IAM、缺損・停止 alert を定義した。

設定追加は現在の deploy plan checker が拒否するため、自動 deploy の許可範圍を擴げず、
本番の個別 plan を確認して手動 apply する。Cloud Scheduler API の有效化もこの plan に含む。
2026-12-22 05:33:52 UTC（14:33:52 JST）に既存 state
`gs://c4se-197915-martian-tofu-state/martian` を使って現行設定の plan を作成し、
18 resource create、2 update、0 destroy を確認した。2 update は旣存 UI・REST uptime check の
`selected_regions` を明示するもの。create は Cloud Scheduler API、SLO service・SLO・metric descriptor、
Cloud Run Job・Scheduler、2 つの service account、project IAM role 2 件、Job 專用 invoker、
4 つの alert policy。旣存の API image、5xx alert、latency dashboard、Hosting には變更がない。
project-wide Monitoring roleを含むplanの承認を得て、2026-12-22に本番applyを完了した。
Cloud Run Job は image digest `sha256:fa78a0f0c5b4d6c279ea05b675e95e9f733b39e63f21b1e034a24c228472c9da` を使ふ。
[planの資源別要約](https://github.com/c4se-jp/martian_imperial_year_table/pull/698#issuecomment-7937012872)を參照。
2026-12-22 に18 resourceを作成し、旣存 uptime check の2 region設定を更新した。
初囘applyではMonitoring APIがSLO filterに單一resource typeを要求し、Cloud Run Jobのmemoryに512 MiBを要求したため、filterに `resource.type="global"` を追加し、memoryを `512Mi` に修正した。
殘り5 resourceを再applyし、最終適用後のplanでresource變更がないことを確認した。
初囘の定期實行は2026-12-22 06:00 UTCに成功。UI・RESTとも05:50 UTCの窗を6地點完全・良好として記錄した。
欠損・停止alertの意圖的な異常遷移とメール通知は未檢證。新しいcustom metricのrolling 30日分が蓄積するまでは、十分な30日SLO値を評價できない。

本番の初囘窗で正常系を確認した。障礙・缺損・窗境界・遲延到着のケースとalert通知は未檢證で、
別途確認が必要である。實測測定値の發生時刻から到着時刻は分からないので、
10 分の cut-off が適切かは繼續して確認する。

### 舊集約規則の試作品

`uptime-slo-experiment.mjs` は外部への讀み書きを行はない試作品で、
本番の SLO や通知には接續してゐない。固定された地點集合と締切を入力として、
各地點の窗內の最新點を一票とし、同時刻に矛盾する點は判定不能とする。
2 地點以上の失敗が確定すれば `bad`、それ以外で缺損・矛盾があれば `unknown`、
全地點が判定可能で失敗が 1 地點以下なら `good` とする。
窗は開始を含み終了を含まず、締切後に到着した點は採用しない。

`node --test infra/google/uptime-slo-experiment.test.mjs` で舊試作品の判定規則を
人工データで確認できる。これは現行集約器の動作確認ではない。現行集約器は本番の正常系を
確認濟みで、障礙・缺損・窗境界・遲延到着のruntime確認が殘る。

SLO 集約・監視停止檢知のresourceは本番適用濟み。正常系の初囘實行を確認したが、
alert遷移とメール通知、30日分のSLO値確認は未完了。

2026-12-29 JST に Cloud Monitoring API を讀み取り、UI・RESTの本番SLO alert設定が
OpenTofu定義と一致することを確認した。意圖的な異常遷移・復舊とメール受信は
まだ確認してゐない。Schedulerを一時停止する實動作試驗は、監視停止時閒と復舊方法を
含む作業計劃が整うまで實施しない。30日分の履歷も未蓄積。
