using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace QuickLauncher
{
    class MainForm : Form
    {
        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
        const int WM_HOTKEY = 0x0312, HOTKEY_ID = 0x5151;

        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
        readonly NotifyIcon tray = new NotifyIcon();
        readonly Updater updater = new Updater();
        readonly System.Windows.Forms.Timer debounce = new System.Windows.Forms.Timer { Interval = 700 };
        readonly System.Windows.Forms.Timer updateTimer = new System.Windows.Forms.Timer();
        FileSystemWatcher watcher;
        DateTime lastSelfWrite = DateTime.MinValue;
        bool allowShow, reallyExit, webReady, editing;
        string hotkeyText = "";
        readonly bool startHidden;

        public MainForm(string[] args)
        {
            bool installed = args.Contains("--installed");
            startHidden = args.Contains("--tray");
            Text = "QuickLauncher";
            using (var s = typeof(MainForm).Assembly.GetManifestResourceStream("app.ico")) Icon = new Icon(s);
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(640, 420);
            KeyPreview = true;
            BackColor = Color.FromArgb(245, 246, 248);
            LoadBounds();
            Controls.Add(web);

            tray.Icon = Icon;
            tray.Text = "QuickLauncher";
            tray.Visible = true;
            var menu = new ContextMenuStrip();
            menu.Items.Add("開く", null, (s, e) => ShowLauncher());
            menu.Items.Add("データのフォルダを開く", null, (s, e) => Launcher.Open(Paths.DataDir, false));
            menu.Items.Add("更新を確認", null, async (s, e) => tray.ShowBalloonTip(3000, "QuickLauncher", await updater.CheckAndStage(), ToolTipIcon.Info));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("終了", null, (s, e) => ExitApp());
            tray.ContextMenuStrip = menu;
            tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) ToggleLauncher(); };

            CreateHandle();
            var _ = web.Handle;
            EnsureDataFiles();
            ApplySettingsFromFile();
            StartWatcher();
            StartShowListener();
            InitWeb();

            Task.Run(() => updater.CleanupOld());
            updateTimer.Interval = 20 * 1000;
            updateTimer.Tick += async (s, e) =>
            {
                updateTimer.Interval = 4 * 60 * 60 * 1000;
                await updater.CheckAndStage();
                TryApplyUpdate();
            };
            updateTimer.Start();

            if (args.Contains("--updated"))
                tray.ShowBalloonTip(4000, "QuickLauncher", "v" + Updater.CurrentText + " に更新しました", ToolTipIcon.Info);
            if (installed)
                tray.ShowBalloonTip(6000, "QuickLauncher", "インストールしました。" + hotkeyText + " でいつでも開けます。", ToolTipIcon.Info);

            allowShow = !startHidden;
        }

        // ---------- 表示・非表示 ----------
        protected override void SetVisibleCore(bool value)
        {
            if (!allowShow) value = false;
            base.SetVisibleCore(value);
        }

        void ShowLauncher()
        {
            allowShow = true;
            if (!Visible) PlaceOnCursorScreen();
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            SetForegroundWindow(Handle);
            web.Focus();
            Emit("shown");
        }

        void HideLauncher()
        {
            SaveBounds();
            Hide();
            Emit("hidden");
            TryApplyUpdate();
        }

        void ToggleLauncher()
        {
            if (Visible && ContainsFocus && WindowState != FormWindowState.Minimized) HideLauncher();
            else ShowLauncher();
        }

        void PlaceOnCursorScreen()
        {
            var scr = Screen.FromPoint(Cursor.Position).WorkingArea;
            int w = Math.Min(Width, scr.Width), h = Math.Min(Height, scr.Height);
            Bounds = new Rectangle(scr.Left + (scr.Width - w) / 2, scr.Top + (scr.Height - h) / 2, w, h);
        }

        void LoadBounds()
        {
            var o = File.Exists(Paths.WindowFile) ? Json.Obj(SafeRead(Paths.WindowFile)) : null;
            Size = new Size(Math.Max(640, o.Int("w", 1100)), Math.Max(420, o.Int("h", 720)));
            PlaceOnCursorScreen();
        }

        void SaveBounds()
        {
            try
            {
                if (WindowState != FormWindowState.Normal) return;
                Paths.WriteText(Paths.WindowFile, Json.Ser(new { w = Width, h = Height }));
            }
            catch { }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!reallyExit && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideLauncher();
                return;
            }
            base.OnFormClosing(e);
        }

        void ExitApp()
        {
            reallyExit = true;
            SaveBounds();
            tray.Visible = false;
            try { UnregisterHotKey(Handle, HOTKEY_ID); } catch { }
            Application.Exit();
        }

        void TryApplyUpdate()
        {
            if (Visible || editing) return;
            if (updater.PendingVersion == null) return;
            try { if (updater.Apply()) ExitApp(); } catch { }
        }

        // ---------- ホットキー ----------
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY && m.WParam.ToInt32() == HOTKEY_ID) { ToggleLauncher(); return; }
            base.WndProc(ref m);
        }

        string RegisterHotkey(string text)
        {
            UnregisterHotKey(Handle, HOTKEY_ID);
            if (string.IsNullOrWhiteSpace(text)) return null;
            uint mods = 0x4000; // NOREPEAT
            Keys key = Keys.None;
            foreach (var p in text.Split('+').Select(x => x.Trim()))
            {
                switch (p.ToLowerInvariant())
                {
                    case "ctrl": case "control": mods |= 2; break;
                    case "alt": mods |= 1; break;
                    case "shift": mods |= 4; break;
                    case "win": mods |= 8; break;
                    default:
                        if (!Enum.TryParse(p, true, out key)) return "キー「" + p + "」は使えません";
                        break;
                }
            }
            if (key == Keys.None) return "キーが指定されていません";
            if (!RegisterHotKey(Handle, HOTKEY_ID, mods, (uint)key))
                return "「" + text + "」は他のソフトが使っています。別のキーにしてください";
            hotkeyText = text;
            tray.Text = "QuickLauncher（" + text + "）";
            return null;
        }

        string hotkeyError;
        void ApplySettingsFromFile()
        {
            var s = Json.Obj(SafeRead(Paths.SettingsFile));
            hotkeyError = RegisterHotkey(s.Str("hotkey", "Ctrl+Alt+Space"));
            if (hotkeyError != null) tray.ShowBalloonTip(5000, "QuickLauncher", hotkeyError, ToolTipIcon.Warning);
        }

        // 2つ目の起動 → 「表示して」の合図を受け取る
        void StartShowListener()
        {
            var ev = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowEventName);
            var t = new Thread(() => { while (true) { ev.WaitOne(); BeginInvoke((Action)ShowLauncher); } }) { IsBackground = true };
            t.Start();
        }

        // ---------- データ ----------
        static string SafeRead(string p) { try { return File.Exists(p) ? File.ReadAllText(p, Encoding.UTF8) : ""; } catch { return ""; } }

        void Wrote() => lastSelfWrite = DateTime.Now;

        void EnsureDataFiles()
        {
            Directory.CreateDirectory(Paths.DataDir);
            bool first = !Directory.Exists(Paths.ItemsDir);
            Directory.CreateDirectory(Paths.ItemsDir);
            using (var s = typeof(MainForm).Assembly.GetManifestResourceStream("DataGuide.md"))
            using (var r = new StreamReader(s, Encoding.UTF8))
            {
                var guide = r.ReadToEnd().Replace("{{DATA_DIR}}", Paths.DataDir);
                var p = Path.Combine(Paths.DataDir, "CLAUDE.md");
                if (SafeRead(p) != guide) Paths.WriteText(p, guide);
                var a = Path.Combine(Paths.DataDir, "AGENTS.md");
                if (SafeRead(a) != guide) Paths.WriteText(a, guide);
            }
            if (first) Samples.Create(Paths.ItemsDir);
        }

        void StartWatcher()
        {
            watcher = new FileSystemWatcher(Paths.DataDir)
            {
                IncludeSubdirectories = true,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size
            };
            FileSystemEventHandler h = (s, e) =>
            {
                if (e.FullPath.EndsWith(".tmp")) return;
                BeginInvoke((Action)(() => { debounce.Stop(); debounce.Start(); }));
            };
            watcher.Changed += h; watcher.Created += h; watcher.Deleted += h;
            watcher.Renamed += (s, e) => h(s, e);
            debounce.Tick += (s, e) =>
            {
                debounce.Stop();
                if ((DateTime.Now - lastSelfWrite).TotalSeconds < 1.5) return;
                ApplySettingsFromFile();
                Emit("reload");
            };
            watcher.EnableRaisingEvents = true;
        }

        object LoadAll()
        {
            var items = new List<object>();
            foreach (var dir in Directory.GetDirectories(Paths.ItemsDir).OrderBy(x => x))
            {
                var j = Path.Combine(dir, "item.json");
                if (!File.Exists(j)) continue;
                string memo = SafeRead(Path.Combine(dir, "memo.html")), type = "html";
                if (memo.Length == 0 && File.Exists(Path.Combine(dir, "memo.md"))) { memo = SafeRead(Path.Combine(dir, "memo.md")); type = "md"; }
                items.Add(new { id = Path.GetFileName(dir), json = SafeRead(j), memo, memoType = type });
            }
            return new
            {
                version = Updater.CurrentText,
                dataDir = Paths.DataDir,
                settings = SafeRead(Paths.SettingsFile),
                autostart = Installer.GetAutostart(),
                hotkeyError,
                items
            };
        }

        string ItemDir(string id)
        {
            if (string.IsNullOrEmpty(id) || id.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || id == "." || id == "..")
                throw new Exception("不正なIDです");
            return Path.Combine(Paths.ItemsDir, id);
        }

        string NewItem(string title)
        {
            var baseName = Regex.Replace(title ?? "", @"[\\/:*?""<>|\s]+", "_").Trim('_', '.');
            if (baseName.Length == 0) baseName = "item";
            if (baseName.Length > 40) baseName = baseName.Substring(0, 40);
            var name = baseName; int n = 2;
            while (Directory.Exists(Path.Combine(Paths.ItemsDir, name))) name = baseName + "-" + n++;
            Wrote();
            Directory.CreateDirectory(Path.Combine(Paths.ItemsDir, name));
            return name;
        }

        string UniqueAsset(string dir, string name)
        {
            name = Regex.Replace(Path.GetFileName(name ?? "file"), @"[\\/:*?""<>|]+", "_");
            if (name.Length == 0) name = "file";
            Directory.CreateDirectory(dir);
            var stem = Path.GetFileNameWithoutExtension(name); var ext = Path.GetExtension(name);
            var cand = name; int n = 2;
            while (File.Exists(Path.Combine(dir, cand))) cand = stem + "-" + n++ + ext;
            return cand;
        }

        /// <summary>item.json が入った ZIP を items に取り込む（マニュアルの配布用）。</summary>
        object ImportItemZip(string zipPath, bool dryRun, bool overwrite)
        {
            using (var z = ZipFile.OpenRead(zipPath))
            {
                var ij = z.Entries.FirstOrDefault(en => en.Name.Equals("item.json", StringComparison.OrdinalIgnoreCase)
                                                        && en.FullName.Count(c => c == '/') <= 1);
                if (ij == null) return dryRun ? (object)new { isItem = false } : null;
                var prefix = ij.FullName.Substring(0, ij.FullName.Length - ij.Name.Length);
                var name = prefix.Length > 0 ? prefix.TrimEnd('/') : Path.GetFileNameWithoutExtension(zipPath);
                name = Regex.Replace(name, @"[\\/:*?""<>|]+", "_").Trim('_', '.');
                if (name.Length == 0) name = "item";
                var existing = Path.Combine(Paths.ItemsDir, name);
                if (dryRun) return new { isItem = true, name, exists = Directory.Exists(existing) };

                Wrote();
                string id;
                if (overwrite && Directory.Exists(existing))
                {
                    Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(existing,
                        Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                        Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                    Directory.CreateDirectory(existing);
                    id = name;
                }
                else id = NewItem(name);
                var dir = Path.GetFullPath(ItemDir(id));
                foreach (var en in z.Entries)
                {
                    if (!en.FullName.StartsWith(prefix) || en.Name.Length == 0) continue;
                    var rel = en.FullName.Substring(prefix.Length).Replace('/', '\\');
                    var dest = Path.GetFullPath(Path.Combine(dir, rel));
                    if (!dest.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    en.ExtractToFile(dest, true);
                }
                Wrote();
                return id;
            }
        }

        // ---------- WebView ----------
        async void InitWeb()
        {
            try
            {
                var loader = Path.Combine(Paths.AppDir, "runtimes", "win-x64", "native");
                if (File.Exists(Path.Combine(loader, "WebView2Loader.dll"))) CoreWebView2Environment.SetLoaderDllFolderPath(loader);
                var env = await CoreWebView2Environment.CreateAsync(null, Paths.WebViewDir);
                await web.EnsureCoreWebView2Async(env);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show("画面の表示に必要な「WebView2 ランタイム」が入っていません。\nダウンロードページを開きますか？",
                    "QuickLauncher", MessageBoxButtons.YesNo) == DialogResult.Yes)
                    Process.Start("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
                ExitApp();
                return;
            }
            var core = web.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping("app.ql", Path.Combine(Paths.AppDir, "ui"), CoreWebView2HostResourceAccessKind.Allow);
            core.SetVirtualHostNameToFolderMapping("data.ql", Paths.DataDir, CoreWebView2HostResourceAccessKind.Allow);
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = Environment.GetCommandLineArgs().Contains("--dev");
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            core.WebMessageReceived += OnMessage;
            core.NewWindowRequested += (s, e) => { e.Handled = true; OpenExternal(e.Uri); };
            core.NavigationStarting += (s, e) =>
            {
                if (!e.Uri.StartsWith("https://app.ql/")) { e.Cancel = true; OpenExternal(e.Uri); }
            };
            web.Source = new Uri("https://app.ql/index.html");
        }

        static void OpenExternal(string uri)
        {
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
        }

        void Emit(string ev, object data = null)
        {
            if (!webReady) return;
            try { web.CoreWebView2.PostWebMessageAsString(Json.Ser(new { @event = ev, data })); } catch { }
        }

        async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> msg;
            try { msg = Json.Obj(e.TryGetWebMessageAsString()); } catch { return; }
            var id = msg.Int("id");
            var cmd = msg.Str("cmd", "");
            var a = msg.TryGetValue("args", out var av) ? av as Dictionary<string, object> : null;
            a = a ?? new Dictionary<string, object>();
            object result = null; string error = null;
            try { result = await HandleCmd(cmd, a, e); }
            catch (Exception ex) { error = ex.Message; }
            try { web.CoreWebView2.PostWebMessageAsString(Json.Ser(new { id, ok = error == null, result, error })); } catch { }
        }

        async Task<object> HandleCmd(string cmd, Dictionary<string, object> a, CoreWebView2WebMessageReceivedEventArgs e)
        {
            switch (cmd)
            {
                case "init":
                    webReady = true;
                    if (!startHidden && Visible) Emit("shown");
                    return LoadAll();
                case "load":
                    return LoadAll();
                case "saveItem":
                    {
                        var dir = ItemDir(a.Str("id"));
                        Wrote();
                        Paths.WriteText(Path.Combine(dir, "item.json"), a.Str("json", "{}"));
                        Paths.WriteText(Path.Combine(dir, "memo.html"), a.Str("memo", ""));
                        var md = Path.Combine(dir, "memo.md");
                        if (File.Exists(md)) { var bak = md + ".bak"; if (File.Exists(bak)) File.Delete(bak); File.Move(md, bak); }
                        Wrote();
                        return true;
                    }
                case "newItem":
                    return NewItem(a.Str("title"));
                case "deleteItem":
                    {
                        var dir = ItemDir(a.Str("id"));
                        Wrote();
                        if (Directory.Exists(dir))
                            Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(dir,
                                Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                                Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                        return true;
                    }
                case "launch":
                    Launcher.Run(a.Str("target"), a.Str("args"), a.Str("workdir"), a.Bool("admin"));
                    return true;
                case "open":
                    Launcher.Open(a.Str("path"), a.Bool("reveal"));
                    return true;
                case "openExternal":
                    OpenExternal(a.Str("url"));
                    return true;
                case "listDir":
                    {
                        var p = a.Str("path");
                        return await Task.Run(() => Launcher.ListDir(p));
                    }
                case "icon":
                    return Launcher.IconDataUrl(a.Str("path"));
                case "javaFound":
                    return Launcher.FindJavaw() != null;
                case "pickFile":
                    using (var d = new OpenFileDialog { Title = a.Str("title", "ファイルを選ぶ"), Filter = a.Str("filter", "すべてのファイル|*.*"), DereferenceLinks = false })
                        return d.ShowDialog(this) == DialogResult.OK ? d.FileName : null;
                case "pickFolder":
                    using (var d = new FolderBrowserDialog { Description = a.Str("title", "フォルダを選ぶ"), ShowNewFolderButton = true })
                        return d.ShowDialog(this) == DialogResult.OK ? d.SelectedPath : null;
                case "saveAsset":
                    {
                        var dir = Path.Combine(ItemDir(a.Str("id")), "files");
                        var name = UniqueAsset(dir, a.Str("name"));
                        Wrote();
                        File.WriteAllBytes(Path.Combine(dir, name), Convert.FromBase64String(a.Str("base64", "")));
                        return "files/" + name;
                    }
                case "importFile":
                    {
                        var src = Environment.ExpandEnvironmentVariables(a.Str("path", ""));
                        var dir = Path.Combine(ItemDir(a.Str("id")), "files");
                        var name = UniqueAsset(dir, Path.GetFileName(src));
                        Wrote();
                        await Task.Run(() => File.Copy(src, Path.Combine(dir, name)));
                        Wrote();
                        return "files/" + name;
                    }
                case "importItemZip":
                    {
                        var zipPath = a.Str("path");
                        bool dry = a.Bool("dryRun"), overwrite = a.Bool("overwrite");
                        return await Task.Run(() => ImportItemZip(zipPath, dry, overwrite));
                    }
                case "droppedPaths":
                    {
                        var list = new List<string>();
                        if (e.AdditionalObjects != null)
                            foreach (var o in e.AdditionalObjects)
                                if (o is CoreWebView2File f) list.Add(f.Path);
                        return list;
                    }
                case "saveSettings":
                    {
                        Wrote();
                        Paths.WriteText(Paths.SettingsFile, a.Str("json", "{}"));
                        hotkeyError = RegisterHotkey(a.Str("hotkey", "Ctrl+Alt+Space"));
                        try { Installer.SetAutostart(a.Bool("autostart", true)); } catch { }
                        return new { hotkeyError };
                    }
                case "pauseHotkey":
                    UnregisterHotKey(Handle, HOTKEY_ID);
                    return true;
                case "resumeHotkey":
                    hotkeyError = RegisterHotkey(Json.Obj(SafeRead(Paths.SettingsFile)).Str("hotkey", "Ctrl+Alt+Space"));
                    return hotkeyError;
                case "editing":
                    editing = a.Bool("on");
                    return true;
                case "hide":
                    HideLauncher();
                    return true;
                case "quit":
                    ExitApp();
                    return true;
                case "openDataDir":
                    Launcher.Open(Paths.DataDir, false);
                    return true;
                case "changeDataDir":
                    using (var d = new FolderBrowserDialog { Description = "データを置くフォルダを選んでください（OneDrive なども可）", ShowNewFolderButton = true })
                    {
                        if (d.ShowDialog(this) != DialogResult.OK) return null;
                        Directory.CreateDirectory(Paths.LocalRoot);
                        File.WriteAllText(Paths.DataDirPointer, d.SelectedPath);
                        Restart();
                        return d.SelectedPath;
                    }
                case "checkUpdate":
                    {
                        var s = await updater.CheckAndStage();
                        return new { status = s, pending = updater.PendingVersion?.ToString(3) };
                    }
                case "applyUpdateNow":
                    if (updater.PendingVersion == null) return false;
                    if (updater.Apply()) ExitApp();
                    return true;
                case "setClipboard":
                    Clipboard.SetText(a.Str("text", ""));
                    return true;
                default:
                    throw new Exception("unknown command: " + cmd);
            }
        }

        void Restart()
        {
            reallyExit = true;
            tray.Visible = false;
            Process.Start(new ProcessStartInfo(Paths.ExePath, "--restart") { UseShellExecute = true });
            Application.Exit();
        }
    }
}
