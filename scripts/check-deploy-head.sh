#!/bin/sh
set -eu
header="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
if ! refs="$(git -c "http.extraheader=AUTHORIZATION: basic $header" ls-remote \
  "${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}.git" refs/heads/main)"; then
  echo "main の取得に失敗しました。認證とネットワークを確認してください。" >&2
  exit 1
fi
current="$(printf '%s\n' "$refs" | cut -f1)"
if [ -z "$current" ]; then
  echo "main の參照が見つかりません。" >&2
  exit 1
fi
if [ "$current" != "$GITHUB_SHA" ]; then
  echo "main が更新されたため、舊い commit のデプロイを停止します。" >&2
  exit 1
fi
