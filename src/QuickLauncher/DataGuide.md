# QuickLauncher のデータフォルダ（AI アシスタント向けの説明）

> このファイルは QuickLauncher が起動のたびに書き直します。編集しても元に戻ります。

このフォルダ（`{{DATA_DIR}}`）は、Windows 用ランチャー **QuickLauncher** のデータです。
「〇〇するには」という **目的** ごとに、起動するソフト・やり方のメモ・使い方の動画をまとめています。
アプリはこのフォルダを見張っていて、ファイルを書き換えると **数秒で画面に反映** されます（再起動は不要）。

Claude など AI アシスタントは、ユーザーに頼まれたらここに項目を追加・修正してください。

## フォルダ構成

```
{{DATA_DIR}}
├─ CLAUDE.md / AGENTS.md   … この説明（アプリが上書き）
├─ settings.json           … アプリの設定（基本は触らない）
└─ items/
   └─ <項目ID>/            … 1 つの「目的」= 1 フォルダ。名前は自由（日本語可、重複不可）
      ├─ item.json         … 必須。タイトル・起動するもの・動画
      ├─ memo.html         … やり方のメモ（HTML の断片）。無ければ memo.md（Markdown）でも可
      └─ files/            … メモに貼る画像や、手元の動画ファイル
```

## item.json の書き方

UTF-8（BOM なし）の JSON。`title` 以外は省略できます。

```json
{
  "title": "PDF をひとつにまとめるには",
  "category": "PDF",
  "icon": "📄",
  "pinned": false,
  "order": 10,
  "keywords": ["結合", "くっつける", "merge"],
  "actions": [
    { "label": "PDFsam を起動", "target": "C:\\Program Files\\PDFsam Basic\\pdfsam.exe" },
    { "label": "Java 版ツール", "target": "D:\\tools\\pdftool\\pdftool.jar", "args": "", "workdir": "" },
    { "label": "まとめて変換（バッチ）", "target": "D:\\tools\\convert_all.bat", "admin": false },
    { "label": "オンライン版", "target": "https://www.ilovepdf.com/ja/merge_pdf" },
    { "label": "スキャンした PDF", "target": "%USERPROFILE%\\Documents\\Scan", "preview": true }
  ],
  "videos": [
    { "title": "使い方（YouTube）", "url": "https://www.youtube.com/watch?v=XXXXXXXXXXX" },
    { "title": "手元の録画", "file": "files/howto.mp4" }
  ]
}
```

| 項目 | 意味 |
|---|---|
| `title` | 一覧に出る名前。「〇〇するには」の形がおすすめ |
| `category` | 分類（上部のボタンで絞り込める）。同じ文字列でまとまる |
| `icon` | 絵文字 1 つ。省略すると最初の起動先のアイコン |
| `pinned` | `true` なら一覧の先頭に ⭐ 付きで出る |
| `order` | 並び順（小さいほど上）。省略時はタイトル順 |
| `keywords` | 検索で引っかかってほしい言い換え |
| `actions[].target` | 起動するもの。EXE / JAR / BAT / CMD / PS1 / LNK / 任意のファイル / フォルダ / URL（`https:` `ms-settings:` `shell:` なども可）/ パス無しのコマンド名（`notepad.exe` など）。`%USERPROFILE%` などの環境変数と、データフォルダを表す `%QL_DATA%` が使える |
| `actions[].args` | 引数（省略可） |
| `actions[].workdir` | 作業フォルダ。省略時はファイルのあるフォルダ（BAT が相対パスで動く） |
| `actions[].admin` | `true` で管理者として実行 |
| `actions[].preview` | フォルダのとき `true` なら、画面右下の小窓（ワイプ）にファイル一覧を出す。フォルダは省略時 `true` |
| `videos[].url` | YouTube の URL はアプリ内で再生。それ以外の URL はブラウザで開く |
| `videos[].file` | この項目の `files/` に置いた動画（mp4 / webm）をアプリ内で再生 |
| `videos[].path` | PC 内の動画の絶対パス（既定のプレーヤーで開く） |

最初の `actions` が「メイン」で、一覧で選んで **Enter** を押すとこれが起動します。

## memo.html の書き方

- `<html>` や `<body>` は付けず、中身だけを書く。使えるタグ：`h2 h3 p b i u s mark ul ol li a img hr blockquote table code pre br span`（`style="color:…"` 可）
- 画像は `files/` に置いて `<img src="files/step1.png">` と書く
- リンク `<a href="https://…">` はブラウザで開く。`<a href="run:C:\path\to\app.exe">` と書くとそのソフトを起動する
- 読む人はパソコンに詳しくない年配の方です。**短い文・番号付きの手順・押すボタンの名前は太字** を心がける
- `<script>` や `on…` 属性は表示時に取り除かれます

Markdown のほうが楽なら `memo.md` を置いても表示されます（アプリで編集・保存すると `memo.html` に変わり、元の md は `memo.md.bak` になります）。

## AI アシスタントへのお願い

1. 新しい目的を作るときは `items/` に新しいフォルダを作り、`item.json` と `memo.html` を置く
2. `target` に書くパスは、実際に存在するか確認してから書く（`dir` や `Test-Path` で）
3. 既存の項目を直すときは、ユーザーが書いたメモを消さずに追記・修正する
4. 書いたあとは JSON として正しいか確認する（PowerShell なら `Get-Content item.json -Raw | ConvertFrom-Json`）
5. 削除を頼まれたら、フォルダごと「ごみ箱」へ移す
