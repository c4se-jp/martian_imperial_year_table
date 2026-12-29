# Route 53 record 管理の引き継ぎ

## 決定

Route 53 を `c4se.jp` の authoritative DNS として維持し、本番 hostname に必要な active
record と Firebase / Google site verification record を専用の OpenTofu stack `infra/aws/dns` で
管理する。舊 AWS CDK application stack や
Google Cloud stack に DNS record を含めない。専用 stack は Route 53 record だけを扱ひ、
本番 record には `prevent_destroy = true` を設定する。

state は stack 専用の private backend に置き、versioning と state lock を有効にする。
backend と AWS provider の認証・IAM は、DNS record の import 前に別途用意する。
公開 repository に state、認証情報、実際の record inventory は保存しない。

## 安全な引き継ぎ手順

1. 信頼できる AWS operator 環境で Route 53 hosted zone と現行 record set を讀み取り、
   本番 hostname の A、AAAA、および Firebase / Google site verification TXT を含む対象 record の
   非公開 inventory を保存する。TXT の owner name は zone apex も含めて確認する。同じ owner
   name/type の TXT record は、全 value をひとつの record set として保全する。A/AAAA の値は
   live inventory から取得し、CDK source の舊 CloudFront alias を現行値とみなさない。
2. 専用 OpenTofu backend、provider、hosted zone ID、record 定義を用意する。record resource
   には `prevent_destroy = true` を設定し、初期 plan が record の作成・変更・削除を含まない
   ことを確認する。
3. 先に舊 CDK stack の A/AAAA resource へ `DeletionPolicy: Retain` を適用する。
   change set では record の properties が變はらず、保持 policy だけが變はることを確認する。
   この policy が live stack に反映されるまでは、stack を deploy/destroy しない。
4. 別の change set で舊 CDK stack から A/AAAA resource を外し、retain により live record を
   殘したまま CloudFormation の管理から切り離す。record の値を変更する change set は適用しない。
5. 専用 OpenTofu stack に、inventory と一致する existing record set だけを import する。
   import 後の plan は no-op でなければならない。差分がある場合は apply せず、inventory と
   record definition を見直す。
6. 引き継ぎ前後で Route 53 の record set と外部 DNS 応答を比較し、Firebase Hosting の
   接続確認、Firebase 所有権 TXT、既存の Google site verification TXT を確認する。

DNS、state backend、credential はこの手順書の作成時點で変更してゐない。live zone と
CloudFormation の現況を取得できる AWS operator が、実行前に inventory と change set を
確認する。詳細は [migration backlog](../google/BACKLOG.md) を参照。

2026-12-28 に `8.8.8.8` の public DNS response から `martian-imperial-year-table.c4se.jp` に `hosting-site` と `google-site-verification` の TXT があることを確認した。TXT values は記錄せず、これは authoritative Route 53 inventory の代はりにはならない。

2026-12-29 に `8.8.8.8` で `c4se.jp` の NS を引き、AWS DNS への委任を確認した。同 resolver で本番 hostname は Firebase Hosting の A address を返し、AAAA は返さなかった。CDK source には CloudFront alias の A/AAAA record 定義が残るが、公開 DNS 応答と異なるため、source 定義だけで現行 record を判断しない。AWS、DNS record、CloudFormation state は変更していない。
