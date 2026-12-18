# OpenTofu state の保護と復舊準備

state には通知先を含む設定値や祕密情報が入る可能性がある。
内容や plan JSON を公開 issue・PR・ログに貼らない。バックアップも同等に保護する。
この文書は調査と讀み取りの手順であり、本番 state の書き戻しを自動化しない。

## 確認濟みの構成

2026-12-16 に讀み取りで確認した時點の構成。設定は變はり得る。

- GCS backend: bucket `c4se-197915-martian-tofu-state`、prefix `martian`、
  default workspace の object `martian/default.tfstate`。
- Object Versioning は有効。Soft delete の保持期間は 7 日。
  uniform bucket-level access は有効、public access prevention は enforced。
- state object は live 1 世代・noncurrent 21 世代を確認。最新 noncurrent の
  JSON が state version 4、serial 21、resources 配列を持つことを讀み取りで確認。
  復舊可能性・内容の正しさを確認したわけではない。
- bucket に lifecycle rule はなかった。noncurrent 世代は容量を消費し、
  世代數は増え続け得る。保持期間と費用は別途決める。
- bucket IAM で `allUsers`・`allAuthenticatedUsers` の直接付與は見當たらなかった。
  project 等からの繼承權限や各 principal の最小權限は未監査。

2026-12-16 の追加調査では `gcloud projects get-ancestors` が project 自身のみを
返した。project IAM に `allUsers`・`allAuthenticatedUsers` の binding はなかった。
bucket IAM の `projectOwner`・`projectEditor` は legacy bucket/object owner、
`projectViewer` は legacy bucket/object reader に綁付いてゐる。
project 側には Owner の user 1 件、Editor の service account 5 件、Viewer の
service account 1 件、および Storage Admin の user 1 件がある（同一 principal の
重複は未照合）。bucket にも Object Admin の service account 1 件を直接付與してゐる。
legacy binding により Editor は state の讀取・書込・削除と bucket IAM 變更、
Viewer は一覧・讀取ができる構成である。principal の利用目的・group 展開、
他の役割・deny policy を含む完全な實効權限と、各権限の必要性は未檢證。
業務影響を調べずに project role や bucket binding を削除しない。

Versioning は object の過去世代を保持するが、bucket の削除からは單獨では守らない。
Soft delete の復元可能期間は有限で、削除時に適用されていた policy に依存する。
參考: [Object Versioning](https://cloud.google.com/storage/docs/object-versioning)、
[Soft delete](https://cloud.google.com/storage/docs/soft-delete)。

### 保持方針の候補（未適用）

運用負荷を抑へつつ無制限増加を避ける案として、**noncurrent 化から 90 日以上**
かつ **同名の新しい世代が 10 個以上**ある過去世代を lifecycle で削除し、
現行の 7 日 soft delete を維持することを提案する。2 條件は AND とし、
live state は削除しない。少なくとも新しい 10 世代は保護する一方、世代が
少なければ 90 日を過ぎても殘るため、容量上限や請求上限ではない。
noncurrent からの經過日數を使ひ、object の作成日からの age と混同しない。

これはまだ設定されていない。適用前に bucket 内の全 object と他の利用者、
prefix 適用範圍、ロック用 object や workspace、既存・今後の lifecycle rule、
復舊要件と費用を確認し、IaC 管理方法と plan を承認する。條件に該當する
過去世代は非同期に削除される。soft delete が適用されても永久保存ではない。

## 非破壞の確認

1. 事故調査中は GitHub Actions の deploy と手動 apply を止め、進行中の操作が
   完了してゐることを確認する。ロックを勝手に解除しない。
2. 認證・權限を確認したうへで、世代一覧を表示する。以下は object の metadata のみ。

   ```sh
   gcloud storage ls --all-versions \
     'gs://c4se-197915-martian-tofu-state/martian/default.tfstate'
   ```

3. 調査する世代を明示し、リポジトリ外の本人だけが讀める一時領域へ取得する。
   `GENERATION` は一覧から選んだ數字に置き換へる。保存先は共有・commit しない。

   ```sh
   umask 077
   STATE_DIR="$(mktemp -d)"
   GENERATION='調査する世代番号'
   gcloud storage cat \
     "gs://c4se-197915-martian-tofu-state/martian/default.tfstate#${GENERATION}" \
     > "${STATE_DIR}/candidate.tfstate"
   ```

4. ファイルが正しい候補かを確認する。以下は祕密値を表示せず、構造のみを見る。
   `serial` が大きいことだけで正しい復舊點とは判斷できない。

   ```sh
   python3 - "${STATE_DIR}/candidate.tfstate" <<'PY'
   import json, sys
   with open(sys.argv[1], encoding="utf-8") as f:
       state = json.load(f)
   assert state.get("version") == 4
   assert isinstance(state.get("serial"), int)
   assert state.get("lineage")
   assert isinstance(state.get("resources"), list)
   print("state JSON の構造を確認:", "serial", state["serial"],
         "resources", len(state["resources"]))
   PY
   ```

## 復舊時の判斷

- 最初に現行 state と候補の世代、lineage・serial、實資源、デプロイ履歴を
  安全な環境で比較し、候補を復舊すべきか決める。state だけを戻しても
  Cloud Run 等の實資源は戻らず、その後の plan に變更が現れ得る。
- 現行 state の保全、同時書き込みの防止、正しい backend/workspace、
  generation の競合檢出、必要權限と復舊後の plan を確認する。
  手順を確定し承認を得るまで `tofu state push`、GCS 上書き・復元、
  `force-unlock` は實行しない。
- bucket 自體が削除された場合、Object Versioning だけでは復舊できない。
  Soft delete が有効な期間内なら [bucket の復元手順](https://cloud.google.com/storage/docs/use-soft-deleted-buckets)
  を確認する。CLI/API では bucket の復元と object の復元は別操作。
- 一時ファイルは調査後、保存が必要か確認し、機密として安全に管理・廃棄する。

## 隔離ローカル演習

2026-12-16 に、本番 state を含まない一時ディレクトリの `local` backend と
`terraform_data` のダミー資源を使って演習した。state を 2 回更新し、同一 lineage・
serial 1 と 2 を確認。現行を別ファイルに保全し、古い state を隔離 backend に戻した後、
`tofu plan` が構成との差分を示すことを確認した。古い serial を戻すため、この
隔離演習でのみ `tofu state push -force` を使用した。

**これは GCS の version 選擇・generation precondition・bucket 復元・
實資源との整合性を檢證したものではない。** 本番で `-force` を使ふ手順として
扱ってはならない。GCS を使ふ隔離演習と、復舊權限・手順の實地驗證は未完了。
