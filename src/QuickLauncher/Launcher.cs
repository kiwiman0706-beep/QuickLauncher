using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace QuickLauncher
{
    static class Launcher
    {
        static string X(string s) => Environment.ExpandEnvironmentVariables((s ?? "").Trim());

        public static bool IsUrl(string t) => Regex.IsMatch(t ?? "", @"^[a-zA-Z][a-zA-Z0-9+.\-]+:(?!\\)") && !Regex.IsMatch(t, @"^[a-zA-Z]:[\\/]");

        public static void Run(string target, string args, string workdir, bool admin)
        {
            target = X(target).Trim('"');
            args = X(args);
            if (target.Length == 0) throw new Exception("起動するものが登録されていません");
            if (IsUrl(target)) { Shell(target, null, null, false); return; }
            if (Directory.Exists(target)) { Process.Start("explorer.exe", "\"" + target + "\""); return; }

            bool exists = File.Exists(target);
            bool bare = target.IndexOfAny(new[] { '\\', '/' }) < 0; // notepad.exe など
            if (!exists && !bare) throw new Exception("見つかりません：" + target);

            string wd = workdir != null && workdir.Trim().Length > 0 ? X(workdir) : (exists ? Path.GetDirectoryName(target) : null);
            string ext = Path.GetExtension(target).ToLowerInvariant();
            switch (ext)
            {
                case ".jar":
                    var java = FindJavaw();
                    if (java != null) Start(java, "-jar \"" + target + "\" " + args, wd, admin);
                    else
                    {
                        try { Shell(target, args, wd, admin); }
                        catch { throw new Exception("Java が見つかりません。Java をインストールしてください。"); }
                    }
                    break;
                case ".ps1":
                    Start("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + target + "\" " + args, wd, admin);
                    break;
                default:
                    Shell(target, args, wd, admin);
                    break;
            }
        }

        static void Start(string file, string args, string wd, bool admin)
        {
            var psi = new ProcessStartInfo(file, args) { UseShellExecute = true };
            if (!string.IsNullOrEmpty(wd) && Directory.Exists(wd)) psi.WorkingDirectory = wd;
            if (admin) psi.Verb = "runas";
            Go(psi);
        }

        static void Shell(string file, string args, string wd, bool admin)
        {
            var psi = new ProcessStartInfo(file) { UseShellExecute = true };
            if (!string.IsNullOrEmpty(args)) psi.Arguments = args;
            if (!string.IsNullOrEmpty(wd) && Directory.Exists(wd)) psi.WorkingDirectory = wd;
            if (admin) psi.Verb = "runas";
            Go(psi);
        }

        static void Go(ProcessStartInfo psi)
        {
            try { using (Process.Start(psi)) { } }
            catch (Win32Exception e) when (e.NativeErrorCode == 1223) { /* UAC をキャンセル */ }
        }

        public static void Open(string path, bool reveal)
        {
            path = X(path).Trim('"');
            if (reveal) Process.Start("explorer.exe", "/select,\"" + path + "\"");
            else Shell(path, null, Directory.Exists(path) ? null : SafeDir(path), false);
        }

        static string SafeDir(string p) { try { return Path.GetDirectoryName(p); } catch { return null; } }

        public static string FindJavaw()
        {
            var cands = new List<string>();
            var jh = Environment.GetEnvironmentVariable("JAVA_HOME");
            if (!string.IsNullOrEmpty(jh)) cands.Add(Path.Combine(jh, "bin", "javaw.exe"));
            foreach (var p in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
                if (p.Trim().Length > 0) cands.Add(Path.Combine(p.Trim().Trim('"'), "javaw.exe"));
            foreach (var root in new[] { Environment.GetEnvironmentVariable("ProgramFiles"), Environment.GetEnvironmentVariable("ProgramFiles(x86)") })
            {
                if (string.IsNullOrEmpty(root)) continue;
                foreach (var vendor in new[] { "Java", "Eclipse Adoptium", "Microsoft", "Zulu", "Amazon Corretto", "BellSoft", "Common Files\\Oracle\\Java\\javapath" })
                {
                    var dir = Path.Combine(root, vendor);
                    if (!Directory.Exists(dir)) continue;
                    cands.Add(Path.Combine(dir, "javaw.exe"));
                    try { foreach (var sub in Directory.GetDirectories(dir)) cands.Add(Path.Combine(sub, "bin", "javaw.exe")); } catch { }
                }
            }
            foreach (var c in cands) { try { if (File.Exists(c)) return c; } catch { } }
            return null;
        }

        static readonly Dictionary<string, string> iconCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public static string IconDataUrl(string path)
        {
            path = X(path).Trim('"');
            if (path.Length == 0 || IsUrl(path)) return null;
            if (iconCache.TryGetValue(path, out var c)) return c;
            string r = null;
            try
            {
                if (File.Exists(path))
                    using (var ic = Icon.ExtractAssociatedIcon(path))
                    using (var bmp = ic.ToBitmap())
                    using (var ms = new MemoryStream())
                    {
                        bmp.Save(ms, ImageFormat.Png);
                        r = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                    }
            }
            catch { }
            iconCache[path] = r;
            return r;
        }

        public static object ListDir(string path)
        {
            path = X(path).Trim('"');
            if (!Directory.Exists(path)) throw new Exception("フォルダが見つかりません：" + path);
            var di = new DirectoryInfo(path);
            var list = new List<object>();
            int n = 0;
            foreach (var d in di.EnumerateDirectories())
            {
                if ((d.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                list.Add(new { name = d.Name, dir = true, size = 0L, mtime = d.LastWriteTime.ToString("yyyy/MM/dd HH:mm") });
                if (++n > 800) break;
            }
            var files = new List<FileInfo>();
            foreach (var f in di.EnumerateFiles())
            {
                if ((f.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                files.Add(f);
                if (++n > 1500) break;
            }
            files.Sort((a, b) => b.LastWriteTime.CompareTo(a.LastWriteTime));
            foreach (var f in files)
                list.Add(new { name = f.Name, dir = false, size = f.Length, mtime = f.LastWriteTime.ToString("yyyy/MM/dd HH:mm") });
            return new { path = di.FullName, parent = di.Parent?.FullName, entries = list };
        }
    }
}
