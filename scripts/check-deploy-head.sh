#!/bin/sh
set -eu
current="$(git ls-remote https://github.com/c4se-jp/martian_imperial_year_table.git refs/heads/main | cut -f1)"
if [ -z "$current" ] || [ "$current" != "$GITHUB_SHA" ]; then
  echo "main が更新されたため、舊い commit のデプロイを停止します。" >&2
  exit 1
fi
