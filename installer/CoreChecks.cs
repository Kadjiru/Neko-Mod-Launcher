using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using Neko.Setup;

internal static class CoreChecks
{
    private static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static MemoryStream Package(string relative, string text)
    {
        var memory = new MemoryStream();
        using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, true)) using (var entry = zip.CreateEntry(relative).Open()) { byte[] bytes = Encoding.UTF8.GetBytes(text); entry.Write(bytes, 0, bytes.Length); }
        memory.Position = 0; return memory;
    }
    private static PayloadManifest Manifest(string relative, string text)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(text);
        return new PayloadManifest { schema = 1, productId = InstallerCore.ProductId, version = "0.1.0", files = new List<PayloadFile> { new PayloadFile { path = relative, sha256 = InstallerCore.HashBytes(bytes), size = bytes.Length } } };
    }
    private static int Main(string[] args)
    {
        try
        {
            string scratch = Path.GetFullPath(args[0]);
            if (!scratch.Contains(Path.DirectorySeparatorChar + ".installer-tests" + Path.DirectorySeparatorChar)) throw new Exception("Checks must use the dedicated installer test directory.");
            Directory.CreateDirectory(scratch);
            string root = Path.Combine(scratch, "app");
            using (var zip = Package("src/file.txt", "original")) InstallerCore.Install(zip, Manifest("src/file.txt", "original"), root, null);
            Check(File.ReadAllText(Path.Combine(root, "src/file.txt")) == "original", "install bytes");
            using (var zip = Package("src/file.txt", "updated")) { var result = InstallerCore.Install(zip, Manifest("src/file.txt", "updated"), root, null); Check(File.ReadAllText(Path.Combine(result.PreviousVersion, "src/file.txt")) == "original", "previous version preserved"); }
            File.WriteAllText(Path.Combine(root, "unmanaged.txt"), "KEEP"); File.WriteAllText(Path.Combine(root, "src/file.txt"), "USER CHANGE");
            var removed = InstallerCore.Remove(root);
            Check(removed.Preserved.Count == 1, "changed file must survive");
            Check(File.ReadAllText(Path.Combine(root, "unmanaged.txt")) == "KEEP", "unmanaged file must survive");
            string safe = Path.Combine(scratch, "new-app"); bool refused = false;
            var bad = Manifest("file.txt", "correct");
            using (var zip = Package("file.txt", "CORRUPT")) try { InstallerCore.Install(zip, bad, safe, null); } catch (InvalidDataException) { refused = true; }
            Check(refused && !Directory.Exists(safe), "corrupt payload must not install");
            refused = false; try { InstallerCore.Target(InstallerCore.DataDirectory); } catch (IOException) { refused = true; } Check(refused, "user data root must be protected");
            foreach (string value in new[] { "../x", "C:/x", "x:stream", "NUL.txt", "x/../y", "/x" }) { refused = false; try { InstallerCore.Relative(value); } catch (InvalidDataException) { refused = true; } Check(refused, "unsafe relative path accepted"); }
            string real = Path.Combine(scratch, "bundled-app");
            var manifest = InstallerCore.ParsePayload(File.ReadAllText(args[2]));
            if (args.Length > 3)
            {
                var setup = Assembly.LoadFile(Path.GetFullPath(args[3]));
                using (var input = setup.GetManifestResourceStream("Neko.Payload.json")) using (var text = new StreamReader(input)) manifest = InstallerCore.ParsePayload(text.ReadToEnd());
                using (var zip = setup.GetManifestResourceStream("Neko.Payload.zip")) InstallerCore.Install(zip, manifest, real, null);
            }
            else using (var zip = File.OpenRead(args[1])) InstallerCore.Install(zip, manifest, real, null);
            foreach (var file in manifest.files) Check(InstallerCore.Hash(InstallerCore.Resolve(real, file.path)) == file.sha256, "bundled file hash mismatch");
            using (var node = Process.Start(new ProcessStartInfo(Path.Combine(real, "runtime/node.exe"), "--version") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true }))
            {
                string version = node.StandardOutput.ReadToEnd().Trim(); Check(node.WaitForExit(10000) && node.ExitCode == 0 && version.StartsWith("v24."), "bundled Node runtime failed"); Console.WriteLine("Bundled runtime: " + version);
            }
            var resultRemove = InstallerCore.Remove(real); Check(resultRemove.Preserved.Count == 0 && !Directory.Exists(real), "clean bundle uninstall");
            Console.WriteLine("PASS: install, upgrade backup, changed/unmanaged preservation, corrupt payload, protected data directory, traversal, real bundle hashes, bundled Node, clean uninstall.");
            return 0;
        }
        catch (Exception e) { Console.Error.WriteLine(e); return 1; }
    }
}
