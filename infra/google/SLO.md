# UI・REST 可用性 SLO の調査

## 目標と測定範圍

暫定目標は UI と REST それぞれ過去 30 日間 99%。
30 日間は 5 分窓 8,640 個で、1% は 86.4 窓、時間換算で 7 時間 12 分。
これは暫定目標であり、利用者への SLA や障害を放置してよい時間ではない。

既存の外形監視は本番ドメインへの UI `/` と REST
`/api/imperial-datetime/current` の HTTP 應答・文字列を確認する。
畫面操作や變換結果の正しさ、GraphQL・MCP は測定範圍外。
外形監視なので Cloud Run に屆く前の問題も含む一方、
測定地點からの到達性はすべての利用者の體驗を保証しない。

## 實測と制約

- 2026-12-13 14:46 UTC から 2026-12-14 14:46 UTC の Monitoring API
  `check_passed` を讀み取り、UI と REST のそれぞれで 6 つの `checker_location` を確認。
  この期間の返却値に `false` はなかった。これは障害時の判定を檢證したことにはならない。
- 設定の週期は 300 秒だが、讀み取った一部の系列には各週期内に 10 秒間隔の
  複數點がある。點數をそのまま checker 數や試行回數とみなさない。
  API のページ分割でも同一系列が複數に分かれ得る。
- [SLO API](https://cloud.google.com/monitoring/api/ref_v3/rest/v3/services.serviceLevelObjectives)
  の `goodBadMetricFilter` は窓内に `true` が一つでもあれば good。
  複數 checker の BOOL をそのまま渡すと、一地點の成功で他地點の失敗を隱し得る。
- 同 API の request-based ratio は DELTA または CUMULATIVE の數値系列を要求する。
  `check_passed` は BOOL の GAUGE なので直接は使へない。
- Cloud Run の request-based SLI は利用者數が少ないと標本が少なく、
  Hosting や Cloud Run の手前の障害も測れない。UI・REST の外形可用性の代用にはしない。

## 次に檢證する候補

5 分ごとに checker を集約し、UI・REST ごとに一つの結果を出す方法を優先して調べる。
現行 uptime アラートは 2 地點以上の失敗を條件としてゐるため、
SLO の暫定候補も「同一窓で 2 地點以上失敗なら bad」とする。
ただしこれはまだ決定ではない。複數點の重複、地點別の結果の選び方、
窓の境界と遲延到着を定義し、checker 數の變化にも対応する必要がある。

特に、一部または全地點の測定缺損を成功として扱はないことが必要。
「判定不能」を SLO の分母にどう扱ふかと、監視系自體の停止を別途どう通知するかは未決。
獨自集約と heartbeat を追加する案は費用・權限・障害點が増えるため、
既存機能で目的を滿たせるかと比較する。
採用前に、成功・1 地點失敗・2 地點失敗・一部缺損・全缺損・遲延到着の
各ケースと、Cloud Monitoring 側の缺損窓の扱ひを檢證する。

### 集約規則の試作品

`uptime-slo-experiment.mjs` は外部への讀み書きを行はない試作品で、
本番の SLO や通知には接續していない。固定された地點集合と締切を入力として、
各地點の窓内の最新點を一票とし、同時刻に矛盾する點は判定不能とする。
2 地點以上の失敗が確定すれば `bad`、それ以外で缺損・矛盾があれば `unknown`、
全地點が判定可能で失敗が 1 地點以下なら `good` とする。
窓は開始を含み終了を含まず、締切後に到着した點は採用しない。

`node --test infra/google/uptime-slo-experiment.test.mjs` で人工データを檢證できる。
これは一案の論理檢證であり、各地點に複數點がある理由、固定地點集合の維持、
實際の到着時刻・締切の妥當性は未檢證。再集計の方式、`unknown` の分母への扱ひ、
缺損の通知と Cloud Monitoring SLO への接續も未決である。

SLO 資源・追加の監視資源はまだ作成していない。
