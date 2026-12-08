using System;
using System.IO;

namespace QuickLauncher
{
    static class Paths
    {
        public static readonly string AppDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
        public static readonly string LocalRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QuickLauncher");
        public static readonly string InstallDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "QuickLauncher");
        public static string ExePath => Path.Combine(AppDir, "QuickLauncher.exe");
        public static string WebViewDir => Path.Combine(LocalRoot, "webview");
        public static string UpdateDir => Path.Combine(LocalRoot, "update");
        public static string WindowFile => Path.Combine(LocalRoot, "window.json");
        public static string DataDirPointer => Path.Combine(LocalRoot, "datadir.txt");

        static string _dataDir;
        public static string DataDir
        {
            get
            {
                if (_dataDir != null) return _dataDir;
                string d = null;
                try
                {
                    if (File.Exists(DataDirPointer))
                    {
                        var t = File.ReadAllText(DataDirPointer).Trim();
                        if (t.Length > 0) d = Environment.ExpandEnvironmentVariables(t);
                    }
                }
                catch { }
                if (string.IsNullOrEmpty(d))
                    d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "QuickLauncher");
                Directory.CreateDirectory(d);
                return _dataDir = d;
            }
        }
        public static string ItemsDir => Path.Combine(DataDir, "items");
        public static string SettingsFile => Path.Combine(DataDir, "settings.json");

        public static bool Same(string a, string b) =>
            string.Equals(Path.GetFullPath(a).TrimEnd('\\'), Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);

        public static void CopyDir(string src, string dst)
        {
            Directory.CreateDirectory(dst);
            foreach (var f in Directory.GetFiles(src))
                File.Copy(f, Path.Combine(dst, Path.GetFileName(f)), true);
            foreach (var d in Directory.GetDirectories(src))
                CopyDir(d, Path.Combine(dst, Path.GetFileName(d)));
        }

        public static void WriteText(string path, string text)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, text, new System.Text.UTF8Encoding(false));
            if (File.Exists(path)) File.Replace(tmp, path, null);
            else File.Move(tmp, path);
        }
    }
}
