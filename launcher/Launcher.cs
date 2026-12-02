using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Windows.Forms;

// Thin Windows tray launcher. The mod manager runs in an unprivileged Node
// process; this executable never writes to game directories itself.
internal static class Launcher
{
    private static Process server;
    private static NotifyIcon tray;
    private static string appRoot;
    private static string errorText = "";
    private static bool stopping;
    private static SynchronizationContext context;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        appRoot = AppDomain.CurrentDomain.BaseDirectory;
        if (!File.Exists(Path.Combine(appRoot, "src", "server.mjs")))
        {
            MessageBox.Show("Распакуйте весь архив Neko в одну папку. Рядом с Neko.exe должны находиться папки src и public.", "Neko", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        string node = FindNode();
        if (node == null)
        {
            if (MessageBox.Show("Для Neko нужен Node.js 22 или новее. Открыть официальный сайт для установки LTS-версии?", "Neko — нужен Node.js", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo("https://nodejs.org/") { UseShellExecute = true });
            return;
        }
        bool owner;
        using (var mutex = new Mutex(true, MutexName, out owner))
        {
            if (!owner) { OpenSession(); return; }
            tray = new NotifyIcon { Text = "Neko Mod Launcher", Icon = Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location), Visible = true };
            var menu = new ContextMenuStrip();
            menu.Items.Add("Открыть Neko", null, (s, e) => OpenSession());
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Завершить работу", null, (s, e) => Stop());
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += (s, e) => OpenSession();
            // Establish a WindowsForms synchronization context for child exit.
            using (var anchor = new Control())
            {
                var handle = anchor.Handle;
                context = SynchronizationContext.Current;
                try
                {
                    var start = new ProcessStartInfo(node, "\"" + Path.Combine(appRoot, "src", "server.mjs") + "\" --open")
                    {
                        WorkingDirectory = appRoot,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                        RedirectStandardError = true,
                        RedirectStandardOutput = true
                    };
                    start.EnvironmentVariables["NEKO_MANAGED_LAUNCHER"] = File.Exists(Path.Combine(appRoot,"neko.install.json")) ? "1" : "0";
                    server = new Process { StartInfo = start, EnableRaisingEvents = true };
                    server.ErrorDataReceived += (s, e) => { if (e.Data != null && errorText.Length < 4000) errorText += e.Data + Environment.NewLine; };
                    server.OutputDataReceived += (s, e) => { };
                    server.Exited += (s, e) => context.Post(_ => {
                        if(server.ExitCode==42) { try { LaunchUpdate(); } catch(Exception updateError) { MessageBox.Show(updateError.Message,"Neko — обновление остановлено"); } }
                        else if (!stopping && server.ExitCode != 0) MessageBox.Show("Neko не удалось запустить. Проверьте Node.js и доступ к папке данных.\n\n" + errorText, "Neko", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        tray.Visible = false; Application.ExitThread();
                    }, null);
                    server.Start(); server.BeginErrorReadLine(); server.BeginOutputReadLine();
                    Application.Run();
                }
                catch (Exception e) { MessageBox.Show(e.Message, "Neko", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
                finally { tray.Visible = false; tray.Dispose(); if (server != null) server.Dispose(); }
            }
        }
    }
    private static string FindNode()
    {
        string bundled = Path.Combine(appRoot, "runtime", "node.exe");
        if (CheckNode(bundled)) return bundled;
        foreach (string segment in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            try { string file = Path.Combine(segment.Trim('"'), "node.exe"); if (CheckNode(file)) return file; } catch { }
        }
        string standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        if (CheckNode(standard)) return standard;
        // A developer can provide a local runtime path without embedding it in
        // the source, ZIP, or executable shipped to another computer.
        string hint = Path.Combine(appRoot, ".node-path");
        if (File.Exists(hint)) { string file = File.ReadAllText(hint).Trim(); if (CheckNode(file)) return file; }
        return null;
    }
    private static bool CheckNode(string file)
    {
        if (!File.Exists(file)) return false;
        try
        {
            using (var process = Process.Start(new ProcessStartInfo(file, "--version") { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden, RedirectStandardOutput = true }))
            {
                if (!process.WaitForExit(5000)) return false;
                var match = Regex.Match(process.StandardOutput.ReadToEnd(), @"^v(\d+)\.");
                return match.Success && Int32.Parse(match.Groups[1].Value) >= 22;
            }
        } catch { return false; }
    }
    private static string DataRoot { get { return Environment.GetEnvironmentVariable("NEKO_DATA_DIR") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"NekoModLauncher"); } }
    private static string MutexName { get { if(String.IsNullOrEmpty(Environment.GetEnvironmentVariable("NEKO_DATA_DIR")))return "Local\\NekoModLauncherDesktop";using(var hash=SHA256.Create())return "Local\\NekoModLauncherDesktop-"+BitConverter.ToString(hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(Path.GetFullPath(DataRoot).ToLowerInvariant()))).Replace("-",""); } }
    private static string SessionFile { get { return Path.Combine(DataRoot,"session.json"); } }
    private static void LaunchUpdate()
    {
        string updates=Path.Combine(DataRoot,"updates");
        var data=new JavaScriptSerializer().DeserializeObject(File.ReadAllText(Path.Combine(updates,"pending.json"))) as System.Collections.Generic.Dictionary<string,object>;
        string installer=Path.GetFullPath((string)data["installer"]), expected=(string)data["sha256"];
        if(!installer.StartsWith(updates+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||!Regex.IsMatch(expected,@"^[a-f0-9]{64}$"))throw new IOException("Неверный путь обновления.");
        string current=Path.GetPathRoot(installer);
        foreach(string piece in installer.Substring(current.Length).Split(Path.DirectorySeparatorChar)){current=Path.Combine(current,piece);if((File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new IOException("Ссылка в пути обновления запрещена.");}
        using(var hash=SHA256.Create())using(var input=File.OpenRead(installer))if(BitConverter.ToString(hash.ComputeHash(input)).Replace("-","").ToLowerInvariant()!=expected)throw new IOException("Файл обновления изменён. Установка остановлена.");
        string parameters="--update --wait-for "+Process.GetCurrentProcess().Id+" --target \""+appRoot.TrimEnd(Path.DirectorySeparatorChar)+"\"";
        Process.Start(new ProcessStartInfo(installer,parameters){WorkingDirectory=Path.GetDirectoryName(installer),UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden});
    }
    private static string SessionUrl()
    {
        var data = new JavaScriptSerializer().DeserializeObject(File.ReadAllText(SessionFile)) as System.Collections.Generic.Dictionary<string, object>;
        string url = data["url"] as string;
        if (url == null || !Regex.IsMatch(url, @"^http://127\.0\.0\.1:\d{1,5}/#[a-f0-9]{64}$")) throw new Exception("Некорректная локальная сессия.");
        return url;
    }
    private static void OpenSession()
    {
        try
        {
            string url = SessionUrl();
            int hash=url.IndexOf('#');
            var request=WebRequest.CreateHttp(url.Substring(0,hash)+"api/window/open");
            request.Proxy=null;request.Method="POST";request.ContentLength=0;request.Timeout=5000;request.Headers["x-neko-token"]=url.Substring(hash+1);
            System.Collections.Generic.Dictionary<string,object> session;
            using(var response=request.GetResponse())using(var input=new StreamReader(response.GetResponseStream()))session=new JavaScriptSerializer().DeserializeObject(input.ReadToEnd()) as System.Collections.Generic.Dictionary<string,object>;
            object value;string profile=session.TryGetValue("profile",out value)?value as string:null;
            string dataRoot=Path.GetFullPath(DataRoot);
            if(profile!=null&&!Path.GetFullPath(profile).StartsWith(dataRoot+Path.DirectorySeparatorChar+".browser-",StringComparison.OrdinalIgnoreCase))throw new IOException("Некорректный профиль окна.");
            foreach (string root in new[] { Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetEnvironmentVariable("ProgramFiles") })
            {
                if (String.IsNullOrEmpty(root)) continue;
                string edge = Path.Combine(root, "Microsoft", "Edge", "Application", "msedge.exe");
                if (File.Exists(edge)&&profile!=null) { Process.Start(new ProcessStartInfo(edge, "--user-data-dir=\""+profile+"\" --no-first-run --disable-background-mode --app=" + url + " --window-size=1480,960") { UseShellExecute = true }); return; }
            }
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch { MessageBox.Show("Neko ещё запускается. Через несколько секунд откройте окно из значка в трее.", "Neko", MessageBoxButtons.OK, MessageBoxIcon.Information); }
    }
    private static async void Stop()
    {
        if (stopping) return;
        try
        {
            string url = SessionUrl(); int hash = url.IndexOf('#');
            var request = WebRequest.CreateHttp(url.Substring(0, hash) + "api/quit");
            request.Proxy = null; request.Method = "POST"; request.ContentLength = 0; request.Timeout = 30000;
            request.Headers["x-neko-token"] = url.Substring(hash + 1);
            stopping = true;
            using (var response = await request.GetResponseAsync()) { }
            tray.Text = "Neko — завершение операции…";
            // Do not kill a process during an install. Its own shutdown waits
            // for queued transactions to finish before releasing the lock.
        }
        catch { stopping = false; MessageBox.Show("Не удалось завершить Neko. Текущая операция не прерывалась. Попробуйте ещё раз после её окончания.", "Neko", MessageBoxButtons.OK, MessageBoxIcon.Information); }
    }
}
