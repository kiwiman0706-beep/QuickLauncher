using System.IO;
using System.Text;

namespace QuickLauncher
{
    /// <summary>はじめて起動したときに入れておく見本。</summary>
    static class Samples
    {
        static void Item(string root, string id, string json, string memo)
        {
            var d = Path.Combine(root, id);
            Directory.CreateDirectory(d);
            File.WriteAllText(Path.Combine(d, "item.json"), json, new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(d, "memo.html"), memo, new UTF8Encoding(false));
        }

        public static void Create(string root)
        {
            Item(root, "00_使い方", @"{
  ""title"": ""このランチャーの使い方"",
  ""category"": ""はじめに"",
  ""icon"": ""🔰"",
  ""pinned"": true,
  ""keywords"": [""ヘルプ"", ""使い方"", ""説明""],
  ""actions"": [
    { ""label"": ""データのフォルダを開く"", ""target"": ""%USERPROFILE%\\Documents\\QuickLauncher"", ""preview"": false }
  ],
  ""videos"": []
}", @"<h2>呼び出し方</h2>
<p><b>Ctrl + Alt + Space</b> を押すと、いつでもこの画面が出ます。もう一度押すか <b>Esc</b> で隠れます。</p>
<h2>使い方</h2>
<ol>
<li>上の検索欄に、やりたいこと（例：<b>PDF</b>、<b>写真</b>）を入れます。</li>
<li>左の一覧から選ぶと、右にやり方のメモや動画が出ます。</li>
<li>青いボタンを押すと、ソフトが起動します。<b>Enter</b> キーでも起動できます。</li>
</ol>
<h2>登録・編集</h2>
<p>右上の <b>✏️ 編集</b> を押すと、編集モードになります。ソフト（EXE・JAR・BAT）やフォルダ、ウェブサイトは、画面にドラッグ＆ドロップするだけで登録できます。</p>
<p>メモには画像を貼り付けられます（スクリーンショットを撮って Ctrl+V）。</p>
");
            Item(root, "01_メモ帳", @"{
  ""title"": ""ちょっとした文字を書くには"",
  ""category"": ""文書"",
  ""icon"": ""📝"",
  ""keywords"": [""メモ"", ""テキスト"", ""notepad""],
  ""actions"": [
    { ""label"": ""メモ帳を開く"", ""target"": ""notepad.exe"" }
  ],
  ""videos"": []
}", @"<p>Windows に最初から入っている「メモ帳」を使います。</p>
<ul><li>保存は <b>Ctrl + S</b></li><li>文字を大きくするには <b>Ctrl + マウスのホイール</b></li></ul>
");
            Item(root, "02_ダウンロード", @"{
  ""title"": ""ダウンロードしたファイルを探すには"",
  ""category"": ""ファイル"",
  ""icon"": ""📥"",
  ""keywords"": [""ダウンロード"", ""保存した""],
  ""actions"": [
    { ""label"": ""ダウンロードフォルダ"", ""target"": ""%USERPROFILE%\\Downloads"", ""preview"": true }
  ],
  ""videos"": []
}", @"<p>インターネットから保存したファイルは、たいてい「ダウンロード」フォルダに入ります。右下の小窓に新しい順に並んでいるので、ダブルクリックで開けます。</p>
");
            Item(root, "03_調べもの", @"{
  ""title"": ""インターネットで調べるには"",
  ""category"": ""インターネット"",
  ""icon"": ""🔎"",
  ""keywords"": [""検索"", ""グーグル"", ""google""],
  ""actions"": [
    { ""label"": ""Google を開く"", ""target"": ""https://www.google.co.jp/"" }
  ],
  ""videos"": []
}", @"<p>検索欄に調べたい言葉を入れて <b>Enter</b>。</p>
");
        }
    }
}
