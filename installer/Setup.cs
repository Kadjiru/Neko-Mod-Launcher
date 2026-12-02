using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Neko.Setup
{
    internal static class SetupProgram
    {
        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            if(args.Length>0)
            {
                try
                {
                    if(args.Length!=5||args[0]!="--update"||args[1]!="--wait-for"||args[3]!="--target")throw new IOException("Неизвестный режим обновления.");
                    // Older launchers start Setup with the installation folder as its working directory.
                    // Windows keeps that directory open, preventing the installer's directory swap.
                    Environment.CurrentDirectory = AppDomain.CurrentDomain.BaseDirectory;
                    int parent;if(!Int32.TryParse(args[2],out parent))throw new IOException("Некорректный процесс обновления.");
                    try{using(var process=Process.GetProcessById(parent))if(!process.WaitForExit(30000))throw new IOException("Neko ещё работает. Повторите обновление после завершения.");}catch(ArgumentException){}
                    if(WindowsIntegration.IsRunning())throw new IOException("Neko ещё запущена.");
                    string root=InstallerCore.Target(args[4]);InstallerCore.ReadInstalled(root);
                    bool desktop=File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"Neko Mod Launcher.lnk"));
                    var manifest=Manifest;using(var payload=Payload)InstallerCore.Install(payload,manifest,root,null);
                    WindowsIntegration.Register(root,manifest.version,desktop);
                    Process.Start(new ProcessStartInfo(Path.Combine(root,"Neko.exe")){UseShellExecute=true});return 0;
                }
                catch(Exception e){MessageBox.Show(e.Message,"Neko — обновление остановлено",MessageBoxButtons.OK,MessageBoxIcon.Warning);return 1;}
            }
            if (!Environment.Is64BitOperatingSystem) { MessageBox.Show("Для этой сборки нужна 64-разрядная Windows 10 или новее.", "Neko"); return 1; }
            Application.Run(new SetupWindow()); return 0;
        }
        public static Stream Payload { get { return Assembly.GetExecutingAssembly().GetManifestResourceStream("Neko.Payload.zip"); } }
        public static PayloadManifest Manifest
        {
            get { using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("Neko.Payload.json")) using (var text = new StreamReader(input)) return InstallerCore.ParsePayload(text.ReadToEnd()); }
        }
    }
    internal sealed class SetupWindow : Form
    {
        private readonly Color accent = Color.FromArgb(184, 154, 238);
        private readonly string target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "NekoModLauncher");
        private readonly Button action = new Button(), cancel = new Button();
        private readonly CheckBox desktop = new CheckBox(), launch = new CheckBox();
        private readonly Label status = new Label(); private readonly ProgressBar progress = new ProgressBar();
        private bool installing, complete;
        public SetupWindow()
        {
            Text = "Neko Mod Launcher — установка"; ClientSize = new Size(660, 465); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
            Icon=Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
            BackColor = Color.FromArgb(21, 21, 29); ForeColor = Color.FromArgb(230, 225, 238); Font = new Font("Segoe UI", 10);
            Controls.Add(new Label { Text = "neko.", Location = new Point(31, 23), Size = new Size(250, 62), Font = new Font("Segoe UI", 35, FontStyle.Bold), ForeColor = accent });
            Controls.Add(new PictureBox { Image = new Icon(Icon,64,64).ToBitmap(), Location = new Point(555,28), Size = new Size(64,64), SizeMode = PictureBoxSizeMode.Zoom });
            Controls.Add(new Label { Text = "MOD LAUNCHER  /  WINDOWS x64", Location = new Point(35, 87), AutoSize = true, ForeColor = Color.FromArgb(140, 127, 158), Font = new Font("Segoe UI", 8) });
            Controls.Add(new Label { Text = "Новая игра. Твоя версия.", Location = new Point(32, 126), Size = new Size(590, 32), Font = new Font("Segoe UI", 17, FontStyle.Bold) });
            Controls.Add(new Label { Text = "Установщик включает приложение и Node.js.\nДополнительная загрузка зависимостей не требуется.", Location = new Point(34, 169), Size = new Size(590, 47), ForeColor = Color.FromArgb(166, 155, 180) });
            Controls.Add(new Label { Text = "Папка программы", Location = new Point(34, 230), AutoSize = true, ForeColor = Color.FromArgb(150, 137, 168), Font = new Font("Segoe UI", 9) });
            Controls.Add(new TextBox { Text = target, ReadOnly = true, Location = new Point(35, 254), Size = new Size(590, 28), BackColor = Color.FromArgb(32, 29, 41), ForeColor = Color.FromArgb(210, 194, 229), BorderStyle = BorderStyle.FixedSingle });
            desktop.Text = "Создать ярлык на рабочем столе"; desktop.Checked = true; desktop.Location = new Point(35, 294); desktop.Size = new Size(420, 27); Controls.Add(desktop);
            launch.Text = "Запустить Neko после установки"; launch.Checked = true; launch.Location = desktop.Location; launch.Size = desktop.Size; launch.Visible = false; Controls.Add(launch);
            status.Location = new Point(35, 332); status.Size = new Size(590, 33); status.ForeColor = Color.FromArgb(150, 137, 168); status.Font = new Font("Segoe UI", 8); status.Text = "Данные и резервные копии модов хранятся отдельно от программы."; Controls.Add(status);
            progress.Location = new Point(35, 374); progress.Size = new Size(590, 6); progress.Visible = false; Controls.Add(progress);
            cancel.Text = "Отмена"; cancel.Location = new Point(375, 409); cancel.Size = new Size(106, 32); cancel.FlatStyle = FlatStyle.Flat; cancel.FlatAppearance.BorderColor = Color.FromArgb(67, 56, 78); cancel.Click += (s, e) => Close(); Controls.Add(cancel);
            action.Text = "Установить"; action.Location = new Point(493, 409); action.Size = new Size(132, 32); action.BackColor = accent; action.ForeColor = Color.FromArgb(30, 24, 40); action.FlatStyle = FlatStyle.Flat; action.FlatAppearance.BorderSize = 0; action.Click += Install; Controls.Add(action);
            FormClosing += (s, e) => { if (installing) e.Cancel = true; };
        }
        private async void Install(object sender, EventArgs eventArgs)
        {
            if (complete)
            {
                if (launch.Checked) try { Process.Start(new ProcessStartInfo(Path.Combine(target, "Neko.exe")) { UseShellExecute = true }); } catch (Exception e) { MessageBox.Show("Программа установлена, но не запустилась автоматически.\n\n" + e.Message, "Neko"); }
                Close(); return;
            }
            if (WindowsIntegration.IsRunning()) { MessageBox.Show("Сначала завершите Neko через значок в трее. Установка не прерывает работу приложения.", "Neko"); return; }
            installing = true; action.Enabled = false; cancel.Enabled = false; desktop.Enabled = false; progress.Visible = true;
            try
            {
                var manifest = SetupProgram.Manifest;
                var result = await Task.Run(() => { using (var payload = SetupProgram.Payload) return InstallerCore.Install(payload, manifest, target, (value, name) => BeginInvoke(new Action(() => { progress.Value = value; status.Text = "Проверка и установка: " + name; }))); });
                var warnings = WindowsIntegration.Register(target, manifest.version, desktop.Checked);
                complete = true; desktop.Visible = false; launch.Visible = true; action.Text = "Готово"; cancel.Text = "Закрыть";
                status.Text = "Neko установлена. " + (result.PreviousVersion != null ? "Прежняя версия сохранена рядом с программой." : "Приятной игры!");
                if (warnings.Count > 0) MessageBox.Show("Программа установлена.\n\n" + String.Join("\n", warnings), "Neko");
            }
            catch (Exception e) { status.Text = "Установка не завершена. Данные модов не удалялись."; MessageBox.Show(e.Message, "Neko — установка остановлена", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
            finally { installing = false; action.Enabled = true; cancel.Enabled = true; desktop.Enabled = true; }
        }
    }
}
