# QuickLauncher

「〇〇するには」という目的から、ソフトの起動・やり方のメモ・使い方の動画にたどり着ける Windows 用ランチャーです。
パソコンにいろいろ入れたけれど、どれを何に使うか忘れてしまう人向けに作りました。

- **キー一発**：`Ctrl + Alt + Space`（変更できます）でどこからでも出てきて、もう一度押すか `Esc` で隠れる
- **軽い**：常駐中は画面を隠しているだけなので、出すのが一瞬。配布物は約 330KB（Windows 10/11 に最初から入っている .NET Framework 4.8 と WebView2 を使う）
- **なんでも起動**：EXE / JAR（Java）/ BAT・CMD / PS1 / ショートカット / フォルダ / URL / `ms-settings:` など
- **メモ**：見出し・太字・色・マーカー・箇条書き・画像の貼り付け（Ctrl+V）ができるワープロ風エディタ
- **動画**：YouTube はアプリの中で再生。手元の mp4 も登録できる
- **マニュアル添付**：PDF・Word・Excel などを項目に添付（項目のフォルダにコピー）。PDF は指定ページからアプリ内で表示
- **ZIP で配れる**：項目フォルダの ZIP を画面にドロップすると取り込める（`manuals/` 参照）
- **ワイプ**：フォルダを登録すると、右下の小窓にファイル一覧（新しい順）。ダブルクリックで開く
- **閲覧モード／編集モード**：普段は押すだけ。`✏️ 編集`（Ctrl+E）にしたときだけ登録・編集できる。ドラッグ＆ドロップで登録
- **自動アップデート**：起動から 20 秒後と、その後 4 時間おきに確認。新しい版は裏でダウンロードして、画面が隠れているときに入れ替わる
- **Claude にも作らせられる**：データは普通のフォルダとファイル（JSON + HTML）。フォルダの `CLAUDE.md` に書き方が書いてあり、ファイルが変わると数秒で画面に反映される

## 入れ方（お父さんの PC で 1 回だけ）

1. [QuickLauncher.zip](https://raw.githubusercontent.com/kiwiman0706-beep/QuickLauncher/main/dist/QuickLauncher.zip) をダウンロードする
2. 右クリック →「すべて展開」
3. 中の `QuickLauncher.exe` をダブルクリックする
   - 「Windows によって PC が保護されました」と出たら「詳細情報」→「実行」（署名していないため）
4. 自動で `%LOCALAPPDATA%\Programs\QuickLauncher` にコピーされ、スタートメニューへの登録と「Windows と一緒に起動」の設定まで済む。展開したフォルダは消してかまわない

これ以降の更新は自動です。

## 使い方

| 操作 | キー |
|---|---|
| 出す／隠す | `Ctrl + Alt + Space`（設定で変更。F1〜F12 や Pause を単独で使うこともできる） |
| 探す | そのまま文字を打つ（ひらがな／カタカナ、全角／半角は区別しない） |
| 選ぶ | `↑` `↓` |
| メインのソフトを起動 | `Enter`（またはダブルクリック） |
| 編集モードの切り替え | `Ctrl + E` |
| 保存 | `Ctrl + S` |
| 隠す・検索を消す | `Esc` |

タスクトレイのアイコンからも開けます。右クリックすると「データのフォルダを開く」「更新を確認」「終了」があります。

## データ

`ドキュメント\QuickLauncher\`（設定画面で OneDrive などに移せます）

```
QuickLauncher\
├─ CLAUDE.md / AGENTS.md   … AI 向けの書き方説明（アプリが自動で書く）
├─ settings.json
└─ items\<項目>\
   ├─ item.json            … タイトル・起動するもの・動画
   ├─ memo.html            … メモ（memo.md でも可）
   └─ files\               … 貼った画像・動画
```

書き方の詳しい説明は [src/QuickLauncher/DataGuide.md](src/QuickLauncher/DataGuide.md) にあります（データフォルダの `CLAUDE.md` と同じ内容です）。

### ローカルの Claude に作らせる

Claude Code（または Claude デスクトップでファイルを扱える状態）で、データフォルダを開いて頼みます。

```
cd "%USERPROFILE%\Documents\QuickLauncher"
claude
> PDFsam を使って PDF を結合する項目を作って。父向けに手順と、YouTube の解説動画も入れて
```

アプリの設定画面か、各項目の編集画面にある「🤖 Claude に頼む」を押すと、依頼文のひな形がコピーされます。

## 父親用マニュアル（manuals/）

`manuals/<項目名>/` に、そのまま取り込める項目を置いています。マニュアル PDF は公開リポジトリには載せず（`.gitignore`）、ZIP にして渡します。起動するソフトの登録は空欄（「未設定」表示）で、実機で登録します。

## 開発

- `src/QuickLauncher/` … C#（.NET Framework 4.8 WinForms + WebView2）。グローバルホットキー・トレイ・起動・ファイル操作・更新を担当
- `src/QuickLauncher/ui/` … 画面（素の HTML/CSS/JS、ビルド不要）。`index.html` をブラウザで直接開くと見本データで動く
- ビルドは Linux でも Windows でも `dotnet build` でできる（`Microsoft.NETFramework.ReferenceAssemblies` を使用）

### リリース（＝自動アップデートの配信）

1. `src/QuickLauncher/QuickLauncher.csproj` の `<Version>` を上げる
2. `./build.sh "変更点"` を実行する（`dist/QuickLauncher.zip` と `dist/version.json` ができる）
3. main に push する。各 PC は 4 時間以内に更新を見つける

アプリは `https://raw.githubusercontent.com/kiwiman0706-beep/QuickLauncher/main/dist/version.json` を見て、ZIP の SHA-256 を確かめてから入れ替えます。
