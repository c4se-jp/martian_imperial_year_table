# OpenTofu state の保護と復舊準備

state と plan には祕密情報が含まれる可能性がある。値や state 本體を公開 issue・PR・
ログへ貼らず、調査用の複製も同等に保護する。

## 構成管理

state bucket は [專用stack](state-bucket/README.md)で管理する。project ID、bucket名、
state object prefix、保持條件、soft delete期閒はoperator-onlyの變數ファイルから渡し、
公開repositoryには含めない。stackはbucketの誤削除を防ぎ、versioningとlifecycleを管理する。

過去世代の削除は非同期で進み、soft deleteの期閒を過ぎると復元できない。保持條件は容量や
請求の上限ではない。變數ファイルはcommitせず、planを確認してからapplyする。

## 非破壞の調査

1. 調査中は自動deployと手動applyを止め、進行中の操作とbackend lockを確認する。
   lockを勝手に解除しない。
2. 認証を確認し、privateな環境變數 `STATE_OBJECT_URI` に對象object URIを設定して世代一覽を得る。

   ```sh
   : "${STATE_OBJECT_URI:?Set the private state object URI}"
   gcloud storage ls --all-versions "$STATE_OBJECT_URI"
   ```

3. 調べる世代だけを權限を絞った一時領域に取得する。URIとgenerationはprivateな環境から渡す。

   ```sh
   umask 077
   STATE_DIR="$(mktemp -d)"
   : "${STATE_OBJECT_URI:?Set the private state object URI}"
   : "${STATE_GENERATION:?Set the selected generation}"
   gcloud storage cat "${STATE_OBJECT_URI}#${STATE_GENERATION}" \
     > "${STATE_DIR}/candidate.tfstate"
   ```

4. state JSONの構造だけを確認し、secretやresource値を出力しない。

   ```sh
   python3 - "${STATE_DIR}/candidate.tfstate" <<'PY'
   import json, sys
   with open(sys.argv[1], encoding="utf-8") as f:
       state = json.load(f)
   assert state.get("version") == 4
   assert isinstance(state.get("serial"), int)
   assert state.get("lineage")
   assert isinstance(state.get("resources"), list)
   print("state structure valid", "serial", state["serial"],
         "resources", len(state["resources"]))
   PY
   ```

5. 調査後、候補stateの保存が不要であることを確認してから、一時ファイルと空になった作業用directoryを削除する。

   ```sh
   rm -f -- "${STATE_DIR}/candidate.tfstate"
   rmdir -- "$STATE_DIR"
   ```

## 復元判斷

- 現行stateと候補のlineage・serial、實resource、deploy履歷を比較する。stateの復元だけでは
  Cloud Runなどの實resourceは戾らず、後續planに差分が出る可能性がある。
- backend・workspace、同時書き込み防止、現行stateの保全、generation precondition、
  復元後planを確認し、手順と候補を承認してから實行する。
- bucket自體が削除された場合は、Object Versioningでは復舊できない。
  [Soft-deleted bucketの復元手順](https://cloud.google.com/storage/docs/use-soft-deleted-buckets)を確認する。
- state objectのgeneration復元とbucket自體の復元は別の操作である。

## 隔離演習

復元手順を確認する際は、production bucketから分離した一時bucketとdummy stateを使ふ。
古いgenerationの復元、復元後planの差分、古いgeneration preconditionによる競合拒否を確認する。
production stateやresourceを演習に使わない。
