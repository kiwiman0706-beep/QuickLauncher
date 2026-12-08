using System;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace QuickLauncher
{
    static class Installer
    {
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        /// <summary>ZIP を展開した場所から起動されたら、%LOCALAPPDATA%\Programs\QuickLauncher にコピーしてそちらを起動する。</summary>
        public static bool NeedsInstall(string[] args)
        {
            if (Array.IndexOf(args, "--portable") >= 0) return false;
            if (File.Exists(Path.Combine(Paths.AppDir, "portable.txt"))) return false;
            return !Paths.Same(Paths.AppDir, Paths.InstallDir);
        }

        public static void Install()
        {
            Paths.CopyDir(Paths.AppDir, Paths.InstallDir);
            var exe = Path.Combine(Paths.InstallDir, "QuickLauncher.exe");
            SetAutostart(true, exe);
            try { CreateShortcut(exe); } catch { }
            Process.Start(new ProcessStartInfo(exe, "--installed") { UseShellExecute = true, WorkingDirectory = Paths.InstallDir });
        }

        public static void SetAutostart(bool on, string exe = null)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (on) k.SetValue("QuickLauncher", "\"" + (exe ?? Paths.ExePath) + "\" --tray");
                else k.DeleteValue("QuickLauncher", false);
            }
        }

        public static bool GetAutostart()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(RunKey))
                return k?.GetValue("QuickLauncher") != null;
        }

        static void CreateShortcut(string exe)
        {
            var dir = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            var t = Type.GetTypeFromProgID("WScript.Shell");
            dynamic sh = Activator.CreateInstance(t);
            dynamic lnk = sh.CreateShortcut(Path.Combine(dir, "QuickLauncher.lnk"));
            lnk.TargetPath = exe;
            lnk.WorkingDirectory = Path.GetDirectoryName(exe);
            lnk.Description = "やりたいことからソフトを起動";
            lnk.Save();
        }
    }
}
