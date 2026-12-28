# Cloud Run image の保持

## 方針

Artifact Registry の cleanup policy は、直近 30 image を保持し、90 日を超えた image を削除し、
`keep-` prefix の tag が付いた image を保持する。Cloud Run は digest を指定して deploy する。

`keep-prod-current` は本番 smoke check を通過した最新 image、`keep-prod-rollback` はその直前に
smoke check を通過した image の digest に付ける。失敗した deploy では Cloud Run が新 revision に
切り替はっていても、次の deploy が smoke check を通過するまで tag は最後に確認できた image を示す。

production workflow は deploy 前に `keep-prod-current` の digest を切り戻し元として保存する。
tag がまだなければ、deploy 前の 100% traffic revision の digest を使ふ。Cloud Run の revision確認、
Firebase Hosting deploy、UI・REST・GraphQL・MCP の smoke check がすべて成功した後にだけ tag を更新する。
最後に両 tag の digest を再讀みし、期待値と一致することを確認する。新 digest が既に
`keep-prod-current` と同じなら、再實行として扱ひ、既存の rollback tag を移動しない。

## tag 移動の影響

Artifact Registry の tag は image digest への別名である。tag を追加・移動しても image contents、
digest、稼働中 revision、traffic は變はらず、image bytes の複製も発生しない。current tag を動かす前に
rollback tag を直前 image へ動かす。rollback tag の移動後は、以前の rollback image は `keep-` による
長期保持から外れるが、直近 30 image と 90 日の通常 cleanup 条件は引き續き適用される。

tag 更新中に失敗した場合は、自動ロールバックを行はない。Cloud Run の traffic と本番の動作を確認し、
Artifact Registry から両 tag の digest を再讀みする。`keep-prod-current` は直近の smoke check
成功 image、`keep-prod-rollback` はその直前に成功した image へ修復する。手動 deploy でも同じ定義で
更新し、古い digest の保護が必要なら別の明示的な `keep-` tag を使ふ。

## 2026-12-28 の適用

Cloud Run revision `martian-api-00030-tvt` が 100% traffic、直前の ready revision が
`martian-api-00029-wlc` であることを確認し、それぞれに `keep-prod-current` と
`keep-prod-rollback` を付与した。cleanup policy と tag collision がないことを確認し、tag の digest
を再讀みして一致を確認。tag の付替へ前に試した日付付き tag は取り除き、今回保持する2 imageだけを
長期保持の対象にした。revision と traffic はタグ操作の前後で變はらなかった。
