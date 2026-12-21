# Jira Auto Expand

Jira Cloud（`*.atlassian.net`）の課題画面で、折りたたまれている部分を自動で開き、閉じるボタンを隠す Chrome 拡張機能です。

- 説明（Description）の「さらに表示」を自動で押す
- 子課題・サブタスクの「すべて表示」を自動で押す
- 「表示を減らす」「Show less」などの折りたたみボタンを隠し、開いた状態を保つ

## インストール

1. [Releases](https://github.com/ryota-abe/jira-auto-expand/releases) から最新の `jira-auto-expand.zip` をダウンロードし、展開します。
2. Chrome で `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダ（`manifest.json` があるフォルダ）を選びます。

更新するときは、新しい zip を同じ場所に展開し直して、拡張機能の一覧で再読み込みボタンを押してください。

Chrome ウェブストアには公開していません。

## 仕組み

`content.js` が Jira のページで動き、次のボタンを `data-testid` で探します。

| ボタン | セレクター | 動き |
|---|---|---|
| 説明の展開 | `button[data-testid='description-field.description-truncation.toggle']` | `aria-expanded` が `true` でなければ押す。`true`（閉じる側）なら隠す |
| 子課題のすべて表示 | `button[data-testid='child-issues-panel.show-all']` | 押す。押した後に「表示を減らす」系の文言になったら隠す |

そのほか、「サブタスクの表示を減らす」「詳細説明を非表示」「Show less」「See less」などの文言のボタンも隠します。

Jira は画面を少しずつ組み立てるため、DOM の変化を `MutationObserver` で見ています。変化のたびには動かさず、150ms 間隔で間引いて実行します（変化が続いても 0.5 秒に 1 回は実行）。このほか、読み込み直後の約 6 秒間は 0.3 秒ごと、その後は 1.5 秒ごとにも確認します。同じボタンは 2 秒以内に続けて押しません。

## うまく動かないとき

Jira 側の更新で `data-testid` が変わると、ボタンが押されなくなります。ブラウザの開発者ツールでボタンの `data-testid` を確かめ、`content.js` 冒頭の `DESCRIPTION_TOGGLE` と `CHILD_SHOW_ALL` を書き換えてください。

## ファイル構成

```
manifest.json   拡張機能の定義（Manifest V3）
content.js      本体
icons/          16 / 32 / 48 / 128px のアイコン
```

## 配布用 zip の作り方

`manifest.json`、`content.js`、`icons/` をまとめて zip にします。zip はリポジトリには入れず（`.gitignore` で除外）、GitHub のリリースに添付して配布します。
