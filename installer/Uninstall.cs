using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

namespace Neko.Setup
{
    internal static class UninstallProgram
    {
        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                string current = Assembly.GetExecutingAssembly().Location;
                if (args.Length == 0)
                {
                    string root = Path.GetDirectoryName(current); InstallerCore.ReadInstalled(root);
                    if (WindowsIntegration.IsRunning()) { MessageBox.Show("Завершите Neko через значок в трее и повторите удаление.", "Neko"); return 1; }
                    if (MessageBox.Show("Удалить программу Neko Mod Launcher?\n\nУстановленные игровые моды, настройки, их манифесты и резервные копии останутся на компьютере. Изменённые и посторонние файлы в папке программы тоже сохранятся.", "Удаление Neko", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
                    string helper = Path.Combine(Path.GetTempPath(), "Neko-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
                    File.Copy(current, helper, false);
                    Process.Start(new ProcessStartInfo(helper, "--perform \"" + root + "\" " + Process.GetCurrentProcess().Id) { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden });
                    return 0;
                }
                if (args.Length != 3 || args[0] != "--perform") throw new IOException("Неизвестный режим удаления.");
                string target = InstallerCore.Target(args[1]);
                if (InstallerCore.Within(target, current)) throw new IOException("Помощник удаления должен работать из временной папки.");
                int parent;
                if (!Int32.TryParse(args[2], out parent)) throw new IOException("Некорректный процесс удаления.");
                try { using (var process = Process.GetProcessById(parent)) if (!process.WaitForExit(10000)) throw new IOException("Исходное окно удаления ещё работает."); } catch (ArgumentException) { }
                if (WindowsIntegration.IsRunning()) throw new IOException("Neko была запущена. Удаление остановлено.");
                InstallerCore.ReadInstalled(target);
                var result = InstallerCore.Remove(target); WindowsIntegration.Unregister(target);
                MessageBox.Show("Программа удалена. Данные Neko, резервные копии и игровые моды сохранены." + (result.Preserved.Count > 0 ? "\n\nИзменённые файлы оставлены в папке программы:\n" + String.Join("\n", result.Preserved) : ""), "Neko", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }
            catch (Exception e) { MessageBox.Show(e.Message, "Neko — удаление остановлено", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
        }
    }
}
