using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace QuickLauncher
{
    /// <summary>
    /// GitHub の main/dist/version.json を見て新しい版があれば裏でダウンロードし、
    /// ウィンドウが隠れているときに入れ替えて再起動する。
    /// </summary>
    class Updater
    {
        public const string VersionUrl = "https://raw.githubusercontent.com/kiwiman0706-beep/QuickLauncher/main/dist/version.json";
        public static Version Current => typeof(Updater).Assembly.GetName().Version;
        public static string CurrentText => Current.ToString(3);

        string Staged => Path.Combine(Paths.UpdateDir, "staged");
        string StagedVerFile => Path.Combine(Staged, ".version");
        readonly SemaphoreSlim gate = new SemaphoreSlim(1, 1);

        public string LastStatus { get; private set; } = "";

        public Version PendingVersion
        {
            get
            {
                try
                {
                    if (File.Exists(StagedVerFile) && File.Exists(Path.Combine(Staged, "QuickLauncher.exe")))
                    {
                        var v = Version.Parse(File.ReadAllText(StagedVerFile).Trim());
                        if (v > Current) return v;
                    }
                }
                catch { }
                return null;
            }
        }

        public void CleanupOld()
        {
            if (PendingVersion != null) return;
            for (int i = 0; i < 5; i++)
            {
                try { if (Directory.Exists(Staged)) Directory.Delete(Staged, true); return; }
                catch { Thread.Sleep(1000); }
            }
        }

        public async Task<string> CheckAndStage()
        {
            if (!await gate.WaitAsync(0)) return LastStatus = "確認中です";
            try
            {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) })
                {
                    http.DefaultRequestHeaders.UserAgent.ParseAdd("QuickLauncher/" + CurrentText);
                    var json = await http.GetStringAsync(VersionUrl + "?t=" + DateTime.UtcNow.Ticks);
                    var info = Json.Obj(json);
                    var latest = Version.Parse(info.Str("version", "0.0.0"));
                    if (latest <= Current) return LastStatus = "最新です（v" + CurrentText + "）";
                    var pend = PendingVersion;
                    if (pend != null && pend >= latest) return LastStatus = "v" + latest.ToString(3) + " を準備済み（次に隠れたとき更新）";

                    var bytes = await http.GetByteArrayAsync(info.Str("url") + "?t=" + DateTime.UtcNow.Ticks);
                    var want = info.Str("sha256", "").ToLowerInvariant();
                    using (var sha = SHA256.Create())
                    {
                        var got = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
                        if (want.Length > 0 && got != want) return LastStatus = "更新ファイルの確認に失敗しました（あとで再試行します）";
                    }
                    Directory.CreateDirectory(Paths.UpdateDir);
                    if (Directory.Exists(Staged)) Directory.Delete(Staged, true);
                    var zip = Path.Combine(Paths.UpdateDir, "download.zip");
                    File.WriteAllBytes(zip, bytes);
                    ZipFile.ExtractToDirectory(zip, Staged);
                    File.Delete(zip);
                    File.WriteAllText(StagedVerFile, latest.ToString(3));
                    return LastStatus = "v" + latest.ToString(3) + " を準備しました";
                }
            }
            catch (Exception e)
            {
                return LastStatus = "更新を確認できませんでした（" + e.Message + "）";
            }
            finally { gate.Release(); }
        }

        /// <summary>新しい exe に「入れ替え」を頼んで自分は終わる。</summary>
        public bool Apply()
        {
            if (PendingVersion == null) return false;
            var exe = Path.Combine(Staged, "QuickLauncher.exe");
            var psi = new ProcessStartInfo(exe,
                "--apply-update \"" + Paths.AppDir + "\" " + Process.GetCurrentProcess().Id)
            { UseShellExecute = false, WorkingDirectory = Staged };
            Process.Start(psi);
            return true;
        }

        /// <summary>staged 側の exe で実行される。旧プロセスの終了を待ってコピーし、新しい版を起動する。</summary>
        public static void RunApplyUpdate(string target, int pid)
        {
            try { using (var p = Process.GetProcessById(pid)) p.WaitForExit(30000); } catch { }
            Thread.Sleep(800);
            var src = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            Exception last = null;
            for (int i = 0; i < 20; i++)
            {
                try { Paths.CopyDir(src, target); last = null; break; }
                catch (Exception e) { last = e; Thread.Sleep(1000); }
            }
            try { File.Delete(Path.Combine(target, ".version")); } catch { }
            var exe = Path.Combine(target, "QuickLauncher.exe");
            Process.Start(new ProcessStartInfo(exe, last == null ? "--tray --updated" : "--tray") { UseShellExecute = true, WorkingDirectory = target });
        }
    }
}
