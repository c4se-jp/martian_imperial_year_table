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

Versioning は object の過去世代を保持するが、bucket の削除からは單獨では守らない。
Soft delete の復元可能期間は有限で、削除時に適用されていた policy に依存する。
參考: [Object Versioning](https://cloud.google.com/storage/docs/object-versioning)、
[Soft delete](https://cloud.google.com/storage/docs/soft-delete)。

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
  復舊手順そのものの實地演習と、繼承 IAM・世代保持方針の確認は未完了。
