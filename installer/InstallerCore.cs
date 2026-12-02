using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Neko.Setup
{
    public sealed class PayloadFile { public string path; public string sha256; public long size; }
    public class PayloadManifest { public int schema; public string productId; public string version; public List<PayloadFile> files; }
    public sealed class InstalledManifest : PayloadManifest { public string root; public string installedAt; }
    public sealed class InstallResult { public string Root; public string PreviousVersion; public int Files; }
    public sealed class RemoveResult { public int Removed; public List<string> Preserved = new List<string>(); }

    public static class InstallerCore
    {
        public const string ProductId = "5439668a-c8ee-45eb-9b90-9402c1133097";
        public const string Marker = "neko.install.json";
        public static readonly string DataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NekoModLauncher");
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };

        public static string Hash(string file)
        {
            using (var input = File.OpenRead(file)) using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
        }
        public static string HashBytes(byte[] value)
        {
            using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(value)).Replace("-", "").ToLowerInvariant();
        }
        public static string Relative(string value)
        {
            if (String.IsNullOrEmpty(value) || value.Length > 220 || Regex.IsMatch(value, @"[\x00-\x1f<>:""|?*]") || value.StartsWith("/") || value.StartsWith("\\")) throw new InvalidDataException("Небезопасный путь в установочном пакете.");
            value = value.Replace('\\', '/').Normalize(NormalizationForm.FormC);
            foreach (string part in value.Split('/'))
                if (part == "" || part == "." || part == ".." || part.EndsWith(".") || part.EndsWith(" ") || Regex.IsMatch(part, @"^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)", RegexOptions.IgnoreCase)) throw new InvalidDataException("Запрещённое имя в установочном пакете.");
            return value;
        }
        public static bool Within(string parent, string candidate)
        {
            string a = Path.GetFullPath(parent).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string b = Path.GetFullPath(candidate).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            return b.StartsWith(a, StringComparison.OrdinalIgnoreCase);
        }
        public static void NoLinks(string target)
        {
            string full = Path.GetFullPath(target), root = Path.GetPathRoot(full), current = root;
            foreach (string part in full.Substring(root.Length).Split(Path.DirectorySeparatorChar))
            {
                if (part.Length == 0) continue;
                current = Path.Combine(current, part);
                try { if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) throw new IOException("Ссылки и junction в папке установки не поддерживаются."); }
                catch (FileNotFoundException) { break; } catch (DirectoryNotFoundException) { break; }
            }
        }
        public static string Target(string target)
        {
            if (String.IsNullOrWhiteSpace(target) || !Path.IsPathRooted(target) || target.StartsWith(@"\\")) throw new IOException("Нужен абсолютный путь к локальной папке.");
            string full = Path.GetFullPath(target).TrimEnd(Path.DirectorySeparatorChar);
            if (full == Path.GetPathRoot(full).TrimEnd(Path.DirectorySeparatorChar) || full.Length < 6) throw new IOException("Нельзя установить программу в корень диска.");
            NoLinks(full);
            // Backups, saved mod manifests and the application installation must
            // never share a directory, including parent/child relationships.
            if (Within(DataDirectory, full) || Within(full, DataDirectory)) throw new IOException("Папка программы должна находиться отдельно от данных и резервных копий Neko.");
            return full;
        }
        public static string Resolve(string root, string relative)
        {
            string result = Path.GetFullPath(Path.Combine(root, Relative(relative).Replace('/', Path.DirectorySeparatorChar)));
            if (!Within(root, result)) throw new IOException("Выход за папку установки.");
            NoLinks(result); return result;
        }
        public static PayloadManifest ParsePayload(string value)
        {
            var manifest = Json.Deserialize<PayloadManifest>(value); Validate(manifest); return manifest;
        }
        private static void Validate(PayloadManifest manifest)
        {
            if (manifest == null || manifest.schema != 1 || manifest.productId != ProductId || manifest.files == null || manifest.files.Count < 1 || manifest.files.Count > 2000 || !Regex.IsMatch(manifest.version ?? "", @"^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$")) throw new InvalidDataException("Неподдерживаемый манифест установки.");
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase); long total = 0;
            foreach (var file in manifest.files)
            {
                string relative = Relative(file.path);
                if (relative.Equals(Marker, StringComparison.OrdinalIgnoreCase) || !seen.Add(relative) || !Regex.IsMatch(file.sha256 ?? "", @"^[0-9a-f]{64}$") || file.size < 0 || file.size > 256L * 1024 * 1024) throw new InvalidDataException("Некорректная запись в манифесте.");
                total = checked(total + file.size);
            }
            if (total > 1024L * 1024 * 1024) throw new InvalidDataException("Установочный пакет слишком большой.");
        }
        public static InstalledManifest ReadInstalled(string root)
        {
            root = Target(root); string marker = Resolve(root, Marker);
            if (!File.Exists(marker)) throw new IOException("Не найден манифест установленной Neko. Автоматическое удаление запрещено.");
            var result = Json.Deserialize<InstalledManifest>(File.ReadAllText(marker, Encoding.UTF8));
            Validate(result);
            if (!String.Equals(Path.GetFullPath(result.root), root, StringComparison.OrdinalIgnoreCase)) throw new IOException("Папка программы не совпадает с манифестом. Удаление остановлено.");
            return result;
        }
        private static List<string> EnumerateFiles(string root)
        {
            var result = new List<string>(); var stack = new Stack<string>(); stack.Push(root);
            while (stack.Count != 0)
            {
                string directory = stack.Pop(); NoLinks(directory);
                foreach (string item in Directory.GetFileSystemEntries(directory))
                {
                    NoLinks(item);
                    if (Directory.Exists(item)) stack.Push(item); else result.Add(item);
                }
            }
            return result;
        }
        private static void CheckExisting(string root)
        {
            if (!Directory.Exists(root)) return;
            if (Directory.GetFileSystemEntries(root).Length == 0) return;
            var previous = ReadInstalled(root);
            var expected = new HashSet<string>(previous.files.Select(f => Resolve(root, f.path)), StringComparer.OrdinalIgnoreCase); expected.Add(Resolve(root, Marker));
            foreach (string file in EnumerateFiles(root)) if (!expected.Contains(file)) throw new IOException("В папке программы есть посторонние файлы. Обновление остановлено, чтобы сохранить их: " + Path.GetFileName(file));
            foreach (var file in previous.files)
            {
                string full = Resolve(root, file.path);
                if (!File.Exists(full) || Hash(full) != file.sha256) throw new IOException("Файл программы изменён. Сохраните свои изменения перед обновлением: " + file.path);
            }
        }
        public static InstallResult Install(Stream zipStream, PayloadManifest payload, string requestedRoot, Action<int, string> progress)
        {
            Validate(payload); string root = Target(requestedRoot); CheckExisting(root);
            string parent = Path.GetDirectoryName(root); Directory.CreateDirectory(parent); NoLinks(parent);
            var drive = new DriveInfo(Path.GetPathRoot(root));
            if (drive.AvailableFreeSpace < payload.files.Sum(f => f.size) + 64L * 1024 * 1024) throw new IOException("Недостаточно свободного места для распаковки программы.");
            string stage = Path.Combine(parent, ".Neko-stage-" + Guid.NewGuid().ToString("N"));
            string backup = Path.Combine(parent, ".Neko-previous-" + Guid.NewGuid().ToString("N"));
            if (!Within(parent, stage) || !Within(parent, backup) || String.Equals(stage, root, StringComparison.OrdinalIgnoreCase)) throw new IOException("Ошибка вычисления временного пути.");
            Directory.CreateDirectory(stage); bool movedOld = false, completed = false;
            try
            {
                var expected = payload.files.ToDictionary(f => f.path, StringComparer.OrdinalIgnoreCase);
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                using (var zip = new ZipArchive(zipStream, ZipArchiveMode.Read, true))
                {
                    if (zip.Entries.Count != payload.files.Count) throw new InvalidDataException("Список файлов архива не совпадает с манифестом.");
                    foreach (var entry in zip.Entries)
                    {
                        string name = Relative(entry.FullName); PayloadFile expectedFile;
                        if (!expected.TryGetValue(name, out expectedFile) || !seen.Add(name) || entry.Length != expectedFile.size || ((entry.ExternalAttributes >> 16) & 0xf000) == 0xa000) throw new InvalidDataException("Непроверенный файл или ссылка в архиве.");
                        string destination = Resolve(stage, name); Directory.CreateDirectory(Path.GetDirectoryName(destination)); NoLinks(destination);
                        using (var input = entry.Open()) using (var output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        {
                            byte[] buffer = new byte[128 * 1024]; long written = 0; int read;
                            while ((read = input.Read(buffer, 0, buffer.Length)) != 0) { written += read; if (written > expectedFile.size) throw new InvalidDataException("Размер файла превышает манифест."); output.Write(buffer, 0, read); }
                            if (written != expectedFile.size) throw new InvalidDataException("Файл распакован не полностью."); output.Flush(true);
                        }
                        if (Hash(destination) != expectedFile.sha256) throw new InvalidDataException("Контрольная сумма не совпадает: " + name);
                        if (progress != null) progress(seen.Count * 85 / payload.files.Count, name);
                    }
                }
                var installed = new InstalledManifest { schema = 1, productId = ProductId, version = payload.version, files = payload.files, root = root, installedAt = DateTime.UtcNow.ToString("o") };
                string markerFile = Resolve(stage, Marker);
                using (var output = new FileStream(markerFile, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { byte[] bytes = new UTF8Encoding(false).GetBytes(Json.Serialize(installed)); output.Write(bytes, 0, bytes.Length); output.Flush(true); }
                // Recheck immediately before swapping directories. Unknown and
                // modified files are never removed to make an update succeed.
                CheckExisting(root); NoLinks(root); NoLinks(stage); NoLinks(backup);
                if (Directory.Exists(root)) { Directory.Move(root, backup); movedOld = true; }
                Directory.Move(stage, root); completed = true;
                if (progress != null) progress(100, "Готово");
                // Keep the previous installation intact instead of recursively
                // deleting a computed path. It is also useful for manual rollback.
                return new InstallResult { Root = root, PreviousVersion = movedOld ? backup : null, Files = payload.files.Count };
            }
            catch
            {
                if (movedOld && !Directory.Exists(root)) { NoLinks(backup); Directory.Move(backup, root); }
                throw;
            }
            finally
            {
                if (!completed && Directory.Exists(stage)) CleanStage(stage, parent);
            }
        }
        private static void CleanStage(string stage, string parent)
        {
            if (!Within(parent, stage) || !Path.GetFileName(stage).StartsWith(".Neko-stage-", StringComparison.Ordinal)) return;
            // The only automatic cleanup scope is our own newly-created stage.
            foreach (string file in EnumerateFiles(stage)) { NoLinks(file); File.Delete(file); }
            RemoveEmptyDirectories(stage);
        }
        private static void RemoveEmptyDirectories(string root)
        {
            NoLinks(root);
            foreach (string child in Directory.GetDirectories(root)) { NoLinks(child); RemoveEmptyDirectories(child); }
            if (Directory.GetFileSystemEntries(root).Length == 0) Directory.Delete(root);
        }
        public static RemoveResult Remove(string requestedRoot)
        {
            string root = Target(requestedRoot); var manifest = ReadInstalled(root); var result = new RemoveResult();
            // Validate all paths before deleting the first owned file.
            foreach (var file in manifest.files) Resolve(root, file.path);
            foreach (var file in manifest.files)
            {
                string full = Resolve(root, file.path);
                if (!File.Exists(full)) continue;
                if (Hash(full) != file.sha256) { result.Preserved.Add(file.path); continue; }
                NoLinks(full); File.Delete(full); result.Removed++;
            }
            if (result.Preserved.Count == 0) File.Delete(Resolve(root, Marker));
            RemoveEmptyDirectories(root);
            return result;
        }
    }
}
