# macOS application

初回及び依存關係の更新後に repository の root で `npm ci` を實行し、`MartianImperialCalendar.xcodeproj` を Xcode で開く。Node.js は root の npm project と同じ version を使用する。

Xcode の build 時に Vite が `bridge.ts` と共通の `imperial_calendar` を bundle し、application に組み込む。生成物を手動で更新する必要はない。Xcode から Node.js が見つからない場合は、Node.js を PATH の通つた場所に設置する。

Dock と Finder の icon は Web 版の `packages/martian_ui/public/favicon.png` から build 時に生成する。元畫像は 260 × 260 px のため、大きな size では擴大される。

現在日時は高天原標準時（`+00:00`）。變換畫面では兩曆の固定オフセットを指定する。七曜表は未實裝。

起動中はメニューバーに火星曆の日時を表示する。クリックすると完全な日時の確認・コピーと變換 window を開く操作ができる。非表示にした場合は、application menu の「メニューバーに現在日時を表示」で再表示できる。macOS の空き領域によつては system が項目を隱す場合がある。

Xcode の Test navigator 又は Product > Test（⌘U）で Swift の單體テストと UI テストを實行できる。UI テストはアプリを起動し、マウスとキーボードを操作する。

bridge の Web 版との照合は `npx vitest run --config macos/vite.config.ts macos/bridge.test.ts` で行ふ。JavaScriptCore 上の補助檢查は、Xcode で build 後、生成された app の `Contents/Resources/calendar-bridge.js` を引數に `swift macos/test-bridge.swift` を實行する。

## Swift の整形

Xcode 16.2 同梱の `swift-format` を使用する。repository の root から實行する。

```sh
xcrun swift-format format --in-place --recursive macos
xcrun swift-format lint --strict --recursive macos
```

設定は `macos/.swift-format` にある。pull request でも同じ Xcode version で檢查する。Xcode の version を更新する際は、formatter の出力の變化も確認する。

## SwiftLint

SwiftLint 0.65.1 を使用する。對應する [release の portable binary](https://github.com/realm/SwiftLint/releases/tag/0.65.1) を用意し、`macos/` で次を實行する。

```sh
swiftlint lint --strict --no-cache
```

設定は `macos/.swiftlint.yml` にある。`swift-format` と競合しないよう複數行の宣言の波括弧と末尾の comma を設定してゐる。pull request では version と SHA-256 を固定して檢查する。build 時に source を自動變更しない。
