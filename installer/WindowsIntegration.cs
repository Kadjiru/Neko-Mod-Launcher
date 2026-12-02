using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32;

namespace Neko.Setup
{
    public static class WindowsIntegration
    {
        private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\NekoModLauncher";
        public static bool IsRunning()
        {
            try { using (var mutex = Mutex.OpenExisting(@"Local\NekoModLauncherDesktop")) return true; }
            catch (WaitHandleCannotBeOpenedException) { return false; }
        }
        public static List<string> Register(string root, string version, bool desktop)
        {
            var warnings = new List<string>();
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(UninstallKey))
                {
                    key.SetValue("DisplayName", "Neko Mod Launcher"); key.SetValue("DisplayVersion", version); key.SetValue("Publisher", "Neko Project");
                    key.SetValue("InstallLocation", root); key.SetValue("DisplayIcon", Path.Combine(root, "Neko.exe"));
                    key.SetValue("UninstallString", "\"" + Path.Combine(root, "Uninstall.exe") + "\"");
                    key.SetValue("NoModify", 1); key.SetValue("NoRepair", 1);
                }
            }
            catch { warnings.Add("Не удалось добавить запись в список установленных приложений."); }
            string menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Neko Mod Launcher");
            try { Directory.CreateDirectory(menu); Shortcut(Path.Combine(menu, "Neko Mod Launcher.lnk"), Path.Combine(root, "Neko.exe"), root, false); Shortcut(Path.Combine(menu, "Удалить Neko.lnk"), Path.Combine(root, "Uninstall.exe"), root, false); }
            catch { warnings.Add("Не удалось создать ярлыки в меню «Пуск»."); }
            if (desktop) try { Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Neko Mod Launcher.lnk"), Path.Combine(root, "Neko.exe"), root, false); } catch { warnings.Add("Не удалось создать ярлык на рабочем столе."); }
            return warnings;
        }
        private static void Shortcut(string shortcut, string target, string workingDirectory, bool remove)
        {
            InstallerCore.NoLinks(shortcut); object shell = null, link = null;
            try
            {
                shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
                link = shell.GetType().InvokeMember("CreateShortcut", System.Reflection.BindingFlags.InvokeMethod, null, shell, new object[] { shortcut });
                string previous = (string)link.GetType().InvokeMember("TargetPath", System.Reflection.BindingFlags.GetProperty, null, link, null);
                if (File.Exists(shortcut) && !String.Equals(previous, target, StringComparison.OrdinalIgnoreCase)) throw new IOException("Чужой ярлык не заменяется.");
                if (remove) { if (File.Exists(shortcut) && String.Equals(previous, target, StringComparison.OrdinalIgnoreCase)) File.Delete(shortcut); return; }
                link.GetType().InvokeMember("TargetPath", System.Reflection.BindingFlags.SetProperty, null, link, new object[] { target });
                link.GetType().InvokeMember("WorkingDirectory", System.Reflection.BindingFlags.SetProperty, null, link, new object[] { workingDirectory });
                link.GetType().InvokeMember("IconLocation", System.Reflection.BindingFlags.SetProperty, null, link, new object[] { Path.Combine(workingDirectory, "Neko.exe") });
                link.GetType().InvokeMember("Save", System.Reflection.BindingFlags.InvokeMethod, null, link, null);
            }
            finally { if (link != null) Marshal.FinalReleaseComObject(link); if (shell != null) Marshal.FinalReleaseComObject(shell); }
        }
        public static void Unregister(string root)
        {
            using (var key = Registry.CurrentUser.OpenSubKey(UninstallKey))
            {
                if (key != null && String.Equals(key.GetValue("InstallLocation") as string, root, StringComparison.OrdinalIgnoreCase)) Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
            }
            string menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Neko Mod Launcher");
            foreach (var pair in new[] { new[] { Path.Combine(menu, "Neko Mod Launcher.lnk"), "Neko.exe" }, new[] { Path.Combine(menu, "Удалить Neko.lnk"), "Uninstall.exe" }, new[] { Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Neko Mod Launcher.lnk"), "Neko.exe" } })
                try { Shortcut(pair[0], Path.Combine(root, pair[1]), root, true); } catch { }
            if (Directory.Exists(menu) && Directory.GetFileSystemEntries(menu).Length == 0) Directory.Delete(menu);
        }
    }
}
