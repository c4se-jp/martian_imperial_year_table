# 認証なし API の濫用對策

## 決定

変換 API と MCP は公開利用を前提とし、認証なしを維持する。Firebase Hosting の rewrite は
Cloud Run の保護境界ではない。Cloud Run の service URL も公開されてゐるため、Hosting だけを
通す制限や Hosting 側の設定を origin 防御として扱はない。

現時點では IP 単位・全体共通の rate limit を追加しない。アプリ instance 内だけの limiter は、
Cloud Run の複数 instance と Firebase Hosting / direct URL の兩経路にまたがる上限にならず、
正確な利用者単位の上限を保証しない。認証を追加すると、一般利用者と外部 MCP client の公開利用を
壞す。Cloud Armor 等の edge 制御を選ぶ場合は、全 ingress を負荷分散経由に揃へる設計と
Firebase Hosting rewrite の到達性を別途検証する。

Cloud Run の現在の容量設定は最大 2 instance、1 instance あたり concurrency 20、CPU 1、
memory 512 MiB、timeout 30 秒で維持する。これらは同時処理量を抑へる設定であり、
リクエスト数や請求額の上限ではない。

## 運用上の確認

- 5xx alert と REST・GraphQL・MCP の合成監視を異常検知に使ふ。これらは濫用を拒否せず、
  Hosting や Cloud Run の前段で失敗した全ての通信も数へない。
- 月額 3,000 JPY の budget alert は補助的な通知とする。閾値メールは未検証で、budget は
  課金停止や hard cap ではない。請求と配信量を定期的に確認する。
- request count の Monitoring series には point のない時間帯がある。この指標だけでは無traffic と
  収集欠損を區別できないため、現時點では數値の request-rate limit を設定する安定した baseline
  とみなさない。

継續する 5xx、配信量の急増、予算の早期消費、または利用者からの abuse 報告があれば再評価する。
その場合は、利用者ごとの上限をどの ingress でも一貫して適用できる shared limiter、または
全 ingress を覆ふ edge 制御のどちらかを設計し、適用前に MCP client を含む正常利用を確認する。

## 2026-12-28 の確認

Cloud Run IAM に `allUsers` invoker があり、ingress は全 traffic を受け入れる設定である。
service URL から `/api/imperial-datetime/current` への read-only GET は HTTP 200 を返した。
直近 30 日の request metric には通常 traffic があり、見えてゐる範圍で持續する 5xx はなかったが、
point のない時間帯がある。これだけで abuse がないことや traffic の完全な水準は立証できない。
新しい認証・rate limit・ingress 設定は適用してゐない。
