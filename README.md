# Jira Auto Expand

Jira Cloud（`*.atlassian.net`）の課題画面で、折りたたまれている部分を自動で開き、閉じるボタンを隠す Chrome 拡張機能です。

- 説明（Description）の「さらに表示」を自動で押す
- 子課題・サブタスクの「すべて表示」を自動で押す
- 「表示を減らす」「Show less」などの折りたたみボタンを隠し、開いた状態を保つ
- ツールバーのアイコンから、全体と各機能をオンオフできる

## インストール

1. [Releases](https://github.com/ryota-abe/jira-auto-expand/releases) から最新の `jira-auto-expand.zip` をダウンロードし、展開します。
2. Chrome で `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダ（`manifest.json` があるフォルダ）を選びます。

更新するときは、新しい zip を同じ場所に展開し直して、拡張機能の一覧で再読み込みボタンを押してください。

Chrome ウェブストアには公開していません。

## 設定

ツールバーの拡張機能アイコンを押すと設定が開きます（拡張機能の一覧の「詳細」→「拡張機能のオプション」からも開けます）。

- 自動展開を使う（全体のオンオフ。オフにすると何も押さず、隠したボタンも元に戻します）
- 説明の「さらに表示」を押す
- 子課題の「すべて表示」を押す
- 「表示を減らす」などのボタンを隠す

設定は `chrome.storage.sync` に保存され、開いている Jira のページにもすぐ反映されます。

## 仕組み

`content.js` が Jira のページで動き、次のボタンを `data-testid` で探します。

| ボタン | セレクター | 動き |
|---|---|---|
| 説明の展開 | `button[data-testid='description-field.description-truncation.toggle']` | 同じページで 1 回だけ押す |
| 子課題のすべて表示 | `button[data-testid='child-issues-panel.show-all']` | 同じページで 1 回だけ押す |

どちらも次のように扱います。`aria-expanded` が付かないボタンでも開閉を繰り返さないよう、押したかどうかはページ（URL）ごとに覚えています。

1. `aria-expanded` が `true`、または「表示を減らす」系の文言なら、閉じる側なので隠す
2. そのページでまだ押していなければ押し、押したときの文言を覚える
3. 押したあとで文言が変わっていたら、閉じる側になったとみなして隠す
4. 文言が同じままなら何もしない（二度押さない）

別の課題を開いて URL が変わると、覚えた内容を捨てて、また 1 回押します。

そのほか、「サブタスクの表示を減らす」「詳細説明を非表示」「Show less」「See less」などの文言のボタンも隠します。

Jira は画面を少しずつ組み立てるため、DOM の変化を `MutationObserver` で見ています。変化のたびには動かさず、150ms 間隔で間引いて実行します（変化が続いても 0.5 秒に 1 回は実行）。このほか、読み込み直後の約 6 秒間は 0.3 秒ごと、その後は 1.5 秒ごとにも確認します。

## うまく動かないとき

Jira 側の更新で `data-testid` が変わると、ボタンが押されなくなります。ブラウザの開発者ツールでボタンの `data-testid` を確かめ、`content.js` 冒頭の `DESCRIPTION_TOGGLE` と `CHILD_SHOW_ALL` を書き換えてください。

## ファイル構成

```
manifest.json   拡張機能の定義（Manifest V3）
content.js      本体
options.html    設定画面（ツールバーのポップアップと拡張機能のオプションで共用）
options.js      設定画面の処理
icons/          16 / 32 / 48 / 128px のアイコン
```

## 配布用 zip の作り方

`manifest.json`、`content.js`、`options.html`、`options.js`、`icons/` をまとめて zip にします。zip はリポジトリには入れず（`.gitignore` で除外）、GitHub のリリースに添付して配布します。
