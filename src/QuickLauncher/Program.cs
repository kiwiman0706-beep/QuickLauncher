using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace QuickLauncher
{
    static class Program
    {
        public const string MutexName = "QuickLauncher.kiwiman0706.single";
        public const string ShowEventName = "QuickLauncher.kiwiman0706.show";

        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main(string[] args)
        {
            if (args.Length >= 3 && args[0] == "--apply-update")
            {
                Updater.RunApplyUpdate(args[1], int.Parse(args[2]));
                return;
            }

            using (var mutex = new Mutex(true, MutexName, out bool created))
            {
                if (!created && Array.IndexOf(args, "--restart") >= 0)
                {
                    try { created = mutex.WaitOne(15000); } catch (AbandonedMutexException) { created = true; }
                }
                if (!created)
                {
                    try { EventWaitHandle.OpenExisting(ShowEventName).Set(); } catch { }
                    return;
                }

                if (Installer.NeedsInstall(args))
                {
                    try
                    {
                        mutex.ReleaseMutex();
                        Installer.Install();
                        return;
                    }
                    catch (Exception e)
                    {
                        MessageBox.Show("インストールできませんでした。このまま起動します。\n" + e.Message, "QuickLauncher");
                    }
                }

                try { SetProcessDPIAware(); } catch { }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm(args));
            }
        }
    }
}
