# 帝國火星曆 (帝国火星曆。Imperial Martian Calendar)

https://martian-imperial-year-table.c4se.jp/

## 略語 (abbreviation)

- grdt : `GregorianDateTime`。グレゴリオ曆でのタイムゾーン附き日時
- juld : `JulianDay`。ユリウス通日
- delta_t : `JulianDay.delta_t`
- tert : `TerrestrialTime`
- mrls : Mars Ls (Areocentric Solar Longitude)
- mrsd : `MarsSolDate`
- imsn : `ImperialSolNumber`
- imdt : `ImperialDateTime`。帝國火星曆でのタイムゾーン附き日時

## 開發用 server の起動

APIサーバー

$ npm run -w martian_api start:dev

Web UI

$ npm run -w martian_ui start:dev

## Web ブラウザーでの動作確認

リポジトリーのルートで Node.js 26 を使ひ、以下を實行します。

```sh
npm ci
npx playwright install --only-shell chromium
npm run test:browser
```

Linux でシステムの依存ライブラリーも必要な場合は、インストール時に
`npx playwright install --with-deps --only-shell chromium` を使ひます。
Playwright が `start:dev` で文書を生成し、開發用サーバーを `http://127.0.0.1:15173` で起動します。
サーバーはテスト後に終了します。ポート 15173 は空けておいてください。API サーバーは不要です。

デスクトップ幅と狹い画面幅の Chromium で、開發者向けメニューの開閉、各文書への移動、
キーボード操作と Escape によるフォーカスの復歸を檢證します。
實機やスクリーンリーダーでの確認は別途必要です。

失敗時は `test-results/` 以下にスクリーンショットとトレースを保存します。
pull request の CI でも同じテストを實行し、失敗時の記錄を `browser-test-results`
として 7 日間保存します。`npx playwright show-trace` で `trace.zip` を開けます。

## packages/

- calendar_svg : 帝國火星曆の七曜表を描畫する library
- imperial_calendar : グレゴリオ曆と帝國火星曆とを相互に變換する library
- martian_api : AWS Lambda で動作する帝國火星曆 Web API。remote MCP server の實裝を含む
- martian_ui : Web frontend
