# Cloud Run image の保持

## 方針

Artifact Registry の cleanup policy は、直近 30 image を保持し、90 日を超えた image を削除し、
`keep-` prefix の tag が付いた image を保持する。Cloud Run は digest を指定して deploy する。

`keep-prod-current` は 100% traffic を受ける最新 ready revision の image、
`keep-prod-rollback` は直前の active image の digest に付ける。production workflow は deploy 前に
現在の 100% traffic revision の digest を保存し、新 revision が ready かつ 100% traffic になった後、
その保存値へ `keep-prod-rollback` を移し、新 digest へ `keep-prod-current` を移す。更新後には
両 tag の digest が意図した値か確認する。これにより現在と直前の一世代を長期保持する。

## tag 移動の影響

Artifact Registry の tag は image digest への別名である。tag を追加・移動しても image contents、
digest、稼働中 revision、traffic は變はらず、image bytes の複製も発生しない。current tag を動かす前に
rollback tag を直前 image へ動かす。rollback tag の移動後は、以前の rollback image は `keep-` による
長期保持から外れるが、直近 30 image と 90 日の通常 cleanup 条件は引き續き適用される。

deploy workflow は Cloud Run の新 revision が 100% traffic を受けた後に tag を更新する。
tag 更新の途中で失敗した場合は、Cloud Run traffic と両 tag の digest を讀み直して、current と
直前の active digest に修正する。手動 deploy を行った場合も、新 revision の 100% traffic を確認してから
同じ規則で tag を更新する。古い digest の保護が必要なら、別の明示的な `keep-` tag を付け、
不要になった時點でその tag だけを削除する。

## 2026-12-28 の適用

Cloud Run revision `martian-api-00030-tvt` が 100% traffic、直前の ready revision が
`martian-api-00029-wlc` であることを確認し、それぞれに `keep-prod-current` と
`keep-prod-rollback` を付与した。cleanup policy と tag collision がないことを確認し、tag の digest
を再讀みして一致を確認。tag の付替へ前に試した日付付き tag は取り除き、今回保持する2 imageだけを
長期保持の対象にした。revision と traffic はタグ操作の前後で變はらなかった。
