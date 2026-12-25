using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class Setup
{
    private const string Package = "StudyApp-Local-Windows";
    private const string Launcher = "Start StudyApp Local.bat";
    private const string StableLauncher = "StudyApp Start.bat";
    private const string DesktopIcon = "StudyApp Desktop.ico";
    private const long MaxBytes = 150L * 1024 * 1024;
    private static readonly Regex Part = new Regex(@"\A[A-Za-z0-9_. @()+-]+\z", RegexOptions.CultureInvariant);
    private static readonly Regex Reserved = new Regex(@"\A(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static bool Greek = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "el";

    private static string Text(string en, string el) { return Greek ? el : en; }

    private static FileAttributes? Attributes(string path)
    {
        try { return File.GetAttributes(path); }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }
    }

    private static void RequireNormalDirectory(string path)
    {
        FileAttributes? attrs = Attributes(path);
        if (!attrs.HasValue || (attrs.Value & FileAttributes.Directory) == 0
            || (attrs.Value & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Setup requires a normal directory: " + path);
    }

    private static Stream Resource(string name)
    {
        Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (stream == null) throw new InvalidDataException("Setup payload is incomplete.");
        return stream;
    }

    private static void VerifyPayload(Stream stream)
    {
        using (Stream checksum = Resource("studyapp.sha256"))
        using (StreamReader reader = new StreamReader(checksum, Encoding.ASCII))
        using (SHA256 hasher = SHA256.Create())
        {
            string expected = reader.ReadToEnd().Trim();
            string actual = BitConverter.ToString(hasher.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
            if (!Regex.IsMatch(expected, @"\A[0-9a-f]{64}\z") || actual != expected)
                throw new InvalidDataException("Setup payload checksum does not match.");
        }
        stream.Position = 0;
    }

    private static string RelativeName(ZipArchiveEntry entry)
    {
        string name = entry.FullName;
        bool directory = name.EndsWith("/", StringComparison.Ordinal);
        string[] parts = name.TrimEnd('/').Split('/');
        if (parts.Length == 0 || parts[0] != Package || (parts.Length == 1 && !directory))
            throw new InvalidDataException("Unexpected package root.");
        foreach (string part in parts)
        {
            if (!Part.IsMatch(part) || part == "." || part == ".." ||
                part.EndsWith(".") || part.EndsWith(" ") || Reserved.IsMatch(part.Split('.')[0]))
                throw new InvalidDataException("Unsafe package path.");
        }
        // New files are created explicitly, never as links.
        int mode = (entry.ExternalAttributes >> 16) & 0xF000;
        if (mode != 0 && mode != 0x8000 && mode != 0x4000)
            throw new InvalidDataException("Unexpected package entry type.");
        return String.Join(Path.DirectorySeparatorChar.ToString(), parts, 1, parts.Length - 1);
    }

    private static void ValidateArchive(ZipArchive archive)
    {
        if (archive.Entries.Count > 4000) throw new InvalidDataException("Too many package entries.");
        HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long total = 0;
        foreach (ZipArchiveEntry entry in archive.Entries)
        {
            string relative = RelativeName(entry);
            if (!names.Add(relative)) throw new InvalidDataException("Duplicate package path.");
            if (entry.Length < 0 || entry.Length > MaxBytes - total)
                throw new InvalidDataException("Package exceeds the extraction limit.");
            total += entry.Length;
        }
    }

    private static void ExtractArchive(ZipArchive archive, string stage)
    {
        foreach (ZipArchiveEntry entry in archive.Entries)
        {
            string relative = RelativeName(entry);
            if (relative.Length == 0) continue;
            string target = Path.GetFullPath(Path.Combine(stage, relative));
            if (!target.StartsWith(stage + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Unsafe destination.");
            if (entry.FullName.EndsWith("/", StringComparison.Ordinal))
            {
                Directory.CreateDirectory(target);
                continue;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            using (Stream input = entry.Open())
            using (FileStream output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                byte[] buffer = new byte[65536];
                long remaining = entry.Length;
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) != 0)
                {
                    if (read > remaining) throw new InvalidDataException("Entry exceeds declared size.");
                    remaining -= read;
                    output.Write(buffer, 0, read);
                }
                if (remaining != 0) throw new InvalidDataException("Entry is incomplete.");
            }
        }
        foreach (string file in new [] { Launcher, StableLauncher, DesktopIcon, "Easy Start StudyApp.bat", "local-companion/easy_start.py", "Stop StudyApp Local Server.bat", "Start Ollama for StudyApp.bat", "dist/index.html", "local-companion/server.py", "local-companion/launch_managed.py", "local-companion/local_update.py", "RELEASE.txt" })
            if (!File.Exists(Path.Combine(stage, file))) throw new InvalidDataException("Setup payload is missing " + file);
        string metadata = File.ReadAllText(Path.Combine(stage, "RELEASE.txt"));
        if (!Regex.IsMatch(metadata, @"(?m)^product=StudyApp Local Windows\r?$") ||
            !Regex.IsMatch(metadata, @"(?m)^version=(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\r?$"))
            throw new InvalidDataException("Setup version metadata is invalid.");
    }

    private static string Install(string parent)
    {
        if (String.IsNullOrWhiteSpace(parent) || !Regex.IsMatch(parent, @"\A(?:[A-Za-z]:[\\/]|\\\\)"))
            throw new IOException("Choose an existing absolute parent folder.");
        parent = Path.GetFullPath(parent);
        // Windows Documents can be redirected. Trust the chosen existing parent,
        // but never follow a reparse point in the product or app directory.
        if (!Directory.Exists(parent)) throw new IOException("Choose an existing parent folder.");
        string root = Path.Combine(parent, "StudyApp");
        string target = Path.Combine(root, "App");
        if (Attributes(root).HasValue) RequireNormalDirectory(root);
        if (Attributes(target).HasValue)
            throw new IOException(Text("StudyApp\\App already exists. Setup does not overwrite existing installations. Use the supported update process instead.",
                "Ο φάκελος StudyApp\\App υπάρχει ήδη. Η εγκατάσταση δεν αντικαθιστά υπάρχοντα αρχεία. Χρησιμοποίησε τη διαδικασία ενημέρωσης."));

        using (Stream stream = Resource("studyapp.payload"))
        {
            VerifyPayload(stream);
            using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                ValidateArchive(archive);
                Directory.CreateDirectory(root);
                RequireNormalDirectory(root);
                string stage = Path.Combine(root, ".studyapp-install-" + Guid.NewGuid().ToString("N"));
                if (Attributes(stage).HasValue) throw new IOException("Setup staging directory exists.");
                Directory.CreateDirectory(stage);
                RequireNormalDirectory(stage);
                try
                {
                    ExtractArchive(archive, stage);
                    RequireNormalDirectory(root);
                    RequireNormalDirectory(stage);
                    Directory.Move(stage, target); // Refuses an existing destination.
                }
                finally
                {
                    // Only remove our own random staging directory on failure.
                    if (Attributes(stage).HasValue)
                    {
                        RequireNormalDirectory(root);
                        RequireNormalDirectory(stage);
                        Directory.Delete(stage, true);
                    }
                }
            }
        }
        return target;
    }

    private static void RequireNormalFile(string path)
    {
        FileAttributes? attrs = Attributes(path);
        if (!attrs.HasValue || (attrs.Value & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
            throw new IOException("Setup requires a normal file: " + path);
    }

    private static string ExistingApp(string parent)
    {
        if (String.IsNullOrWhiteSpace(parent) || !Regex.IsMatch(parent, @"\A(?:[A-Za-z]:[\\/]|\\\\)"))
            throw new IOException(Text("Choose an existing absolute parent folder.", "Επίλεξε έναν υπάρχοντα απόλυτο φάκελο."));
        string root = Path.Combine(Path.GetFullPath(parent), "StudyApp");
        string target = Path.Combine(root, "App");
        RequireNormalDirectory(root);
        RequireNormalDirectory(target);
        foreach (string file in new [] { Launcher, "RELEASE.txt", "dist/index.html", "local-companion/launch_managed.py" })
            RequireNormalFile(Path.Combine(target, file));
        RequireNormalDirectory(Path.Combine(target, "dist"));
        RequireNormalDirectory(Path.Combine(target, "local-companion"));
        string metadata = File.ReadAllText(Path.Combine(target, "RELEASE.txt"));
        if (!Regex.IsMatch(metadata, @"(?m)^product=StudyApp Local Windows\r?$") ||
            !Regex.IsMatch(metadata, @"(?m)^version=(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\r?$"))
            throw new IOException(Text("The selected folder is not a recognized StudyApp installation.", "Ο φάκελος δεν είναι αναγνωρισμένη εγκατάσταση StudyApp."));
        return target;
    }

    private static string Digest(Stream stream)
    {
        using (SHA256 hasher = SHA256.Create())
            return BitConverter.ToString(hasher.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }

    private static bool ReviewedFile(ZipArchive archive, string root, string relative)
    {
        string actual = Path.Combine(root, relative);
        RequireNormalFile(actual);
        ZipArchiveEntry entry = archive.GetEntry(Package + "/" + relative.Replace('\\', '/'));
        if (entry == null) return false;
        using (Stream expected = entry.Open())
        using (Stream installed = File.OpenRead(actual))
            return Digest(expected) == Digest(installed);
    }

    // Existing managed updates deliberately retain the original desktop/BAT
    // entry point. Never replace a BAT while CMD may still be executing it.
    // The separately invoked, version-matched Setup can instead redirect the
    // standard desktop shortcut to a verified stable launcher at the original App root.
    private static string PrepareReviewedLauncher(string root)
    {
        string versions = Path.Combine(root, ".studyapp-versions");
        string marker = Path.Combine(versions, "active");
        if (!Attributes(marker).HasValue) return Launcher; // First-install/recovery.
        RequireNormalDirectory(versions);
        RequireNormalFile(marker);
        if (new FileInfo(marker).Length > 64) throw new IOException("Invalid managed version marker.");
        string tag = File.ReadAllText(marker, Encoding.ASCII).Trim();
        if (!Regex.IsMatch(tag, @"\Av(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\z"))
            throw new IOException("Invalid managed version marker.");
        string active = Path.Combine(versions, tag);
        RequireNormalDirectory(active);
        RequireNormalDirectory(Path.Combine(active, "local-companion"));
        RequireNormalDirectory(Path.Combine(active, "dist"));
        using (Stream stream = Resource("studyapp.payload"))
        {
            VerifyPayload(stream);
            using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                foreach (string file in new [] { Launcher, StableLauncher, DesktopIcon, "RELEASE.txt", "Easy Start StudyApp.bat", "local-companion/easy_start.py" })
                    if (!ReviewedFile(archive, active, file))
                        throw new IOException(Text("Use the verified Setup EXE matching the installed active StudyApp version. Nothing was changed.",
                            "Χρησιμοποίησε το επαληθευμένο Setup της ενεργής έκδοσης StudyApp. Δεν άλλαξε τίποτα."));
                // Exact historical reviewed Windows release BAT bytes only
                // (v1.7.3–1.7.8, v1.7.9–1.7.23), or this same verified Setup.
                string oldDigest;
                using (Stream oldLauncher = File.OpenRead(Path.Combine(root, Launcher)))
                    oldDigest = Digest(oldLauncher);
                if (oldDigest != "9bee34ccd9b36d39cbdb53656c6b7ba3e8ab91d4dd15e17eee7a6b84c2e862d7" &&
                    oldDigest != "20643d844de5d58d8f54e4aace7aa23dc48185b2c6b42fd652c68e892a854ab1" &&
                    !ReviewedFile(archive, root, Launcher))
                    throw new IOException(Text("The original launcher differs from reviewed release files. Its shortcut was not changed.",
                        "Ο αρχικός εκκινητής διαφέρει από τα επαληθευμένα αρχεία. Η συντόμευση δεν άλλαξε."));
                // New stable root aliases are copied from the exact reviewed
                // payload only if absent. Never overwrite an existing file,
                // even if its name looks like one of ours.
                foreach (string file in new [] { StableLauncher, "Easy Start StudyApp.bat", DesktopIcon })
                {
                    string destination = Path.Combine(root, file);
                    if (Attributes(destination).HasValue && !ReviewedFile(archive, root, file))
                        throw new IOException(Text("An existing Easy Start file differs from the verified package. It was not changed.",
                            "Υπάρχει διαφορετικό αρχείο Easy Start. Δεν τροποποιήθηκε."));
                }
                foreach (string file in new [] { StableLauncher, "Easy Start StudyApp.bat", DesktopIcon })
                {
                    string destination = Path.Combine(root, file);
                    if (Attributes(destination).HasValue) continue;
                    ZipArchiveEntry entry = archive.GetEntry(Package + "/" + file);
                    if (entry == null || entry.Length > 32768) throw new IOException("Invalid Easy Start launcher payload.");
                    string stage = Path.Combine(root, ".studyapp-easy-start-" + Guid.NewGuid().ToString("N"));
                    if (Attributes(stage).HasValue) throw new IOException("Easy Start staging file exists.");
                    try
                    {
                        using (Stream expected = entry.Open())
                        using (FileStream output = new FileStream(stage, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            expected.CopyTo(output);
                        File.Move(stage, destination); // Refuses any competing file.
                    }
                    finally
                    {
                        if (File.Exists(stage)) File.Delete(stage);
                    }
                }

            }
        }
        return StableLauncher;
    }

    // Use the built-in Windows Shell shortcut mechanism, not a copied launcher
    // or a new installation. The installed launcher stays at its stable path.
    private static object ComCall(object instance, string name, BindingFlags flags, params object[] args)
    {
        return instance.GetType().InvokeMember(name, flags, null, instance, args);
    }

    private static void ReleaseCom(object instance)
    {
        if (instance != null && Marshal.IsComObject(instance)) Marshal.FinalReleaseComObject(instance);
    }

    private static bool SameShortcut(object shell, string path, string launcher, string target)
    {
        RequireNormalFile(path);
        object shortcut = null;
        try
        {
            shortcut = ComCall(shell, "CreateShortcut", BindingFlags.InvokeMethod, path);
            return String.Equals((string)ComCall(shortcut, "TargetPath", BindingFlags.GetProperty), launcher, StringComparison.OrdinalIgnoreCase)
                && String.Equals((string)ComCall(shortcut, "WorkingDirectory", BindingFlags.GetProperty), target, StringComparison.OrdinalIgnoreCase)
                && String.IsNullOrEmpty((string)ComCall(shortcut, "Arguments", BindingFlags.GetProperty));
        }
        finally { ReleaseCom(shortcut); }
    }

    private static string ShortcutIcon(object shell, string path)
    {
        RequireNormalFile(path);
        object shortcut = null;
        try
        {
            shortcut = ComCall(shell, "CreateShortcut", BindingFlags.InvokeMethod, path);
            return ((string)ComCall(shortcut, "IconLocation", BindingFlags.GetProperty) ?? "").Trim();
        }
        finally { ReleaseCom(shortcut); }
    }

    private static void CreateDesktopShortcut(string target, string desktop, string priorTarget = null, string launcherName = Launcher)
    {
        if (String.IsNullOrWhiteSpace(desktop) || !Directory.Exists(desktop))
            throw new IOException(Text("The Windows desktop folder is unavailable.", "Ο φάκελος επιφάνειας εργασίας δεν είναι διαθέσιμος."));
        string launcher = Path.Combine(target, launcherName);
        RequireNormalFile(launcher);
        string icon = Path.Combine(target, DesktopIcon);
        RequireNormalFile(icon);
        string iconLocation = icon + ",0";
        string destination = Path.Combine(desktop, "StudyApp.lnk");
        string stage = Path.Combine(desktop, ".studyapp-shortcut-" + Guid.NewGuid().ToString("N"));
        string temp = Path.Combine(stage, "StudyApp.lnk");
        object shell = null;
        object shortcut = null;
        bool createdTemp = false;
        bool replacePrior = false;
        bool refreshIconOnly = false;
        string priorLauncher = priorTarget == null ? null : Path.Combine(priorTarget, Launcher);
        string prior = Path.Combine(stage, "previous StudyApp.lnk");
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new IOException("Windows Shell shortcuts are unavailable.");
            shell = Activator.CreateInstance(shellType);
            if (Attributes(destination).HasValue)
            {
                if (SameShortcut(shell, destination, launcher, target))
                {
                    string existingIcon = ShortcutIcon(shell, destination);
                    // Preserve a user's custom icon; refresh only an uncustomized link.
                    if (existingIcon != "" && existingIcon != ",0" && existingIcon != ", 0") return;
                    priorTarget = target;
                    priorLauncher = launcher;
                    replacePrior = true;
                    refreshIconOnly = true;
                }
                else replacePrior = priorTarget != null && SameShortcut(shell, destination, priorLauncher, priorTarget);
                if (!replacePrior)
                    throw new IOException(Text("A different StudyApp desktop shortcut already exists. It was not changed.", "Υπάρχει διαφορετική συντόμευση StudyApp. Δεν τροποποιήθηκε."));
            }
            if (Attributes(stage).HasValue) throw new IOException("Shortcut staging directory exists.");
            Directory.CreateDirectory(stage);
            RequireNormalDirectory(stage);
            createdTemp = true;
            if (refreshIconOnly) File.Copy(destination, temp);
            shortcut = ComCall(shell, "CreateShortcut", BindingFlags.InvokeMethod, temp);
            if (!refreshIconOnly)
            {
                ComCall(shortcut, "TargetPath", BindingFlags.SetProperty, launcher);
                ComCall(shortcut, "WorkingDirectory", BindingFlags.SetProperty, target);
                ComCall(shortcut, "Description", BindingFlags.SetProperty, "StudyApp Local");
            }
            ComCall(shortcut, "IconLocation", BindingFlags.SetProperty, iconLocation);
            ComCall(shortcut, "Save", BindingFlags.InvokeMethod);
            ReleaseCom(shortcut);
            shortcut = null;
            if (!SameShortcut(shell, temp, launcher, target) ||
                (!String.Equals(ShortcutIcon(shell, temp), iconLocation, StringComparison.OrdinalIgnoreCase) &&
                 !String.Equals(ShortcutIcon(shell, temp), icon + ", 0", StringComparison.OrdinalIgnoreCase)))
                throw new IOException("Windows did not save the requested shortcut.");
            if (replacePrior)
            {
                // Rename the recognized old link into our staging folder first,
                // never overwrite a desktop file. If a collision appears, keep
                // the original link safely rather than replace the new occupant.
                if (!SameShortcut(shell, destination, priorLauncher, priorTarget))
                    throw new IOException("The shortcut changed before repair.");
                File.Move(destination, prior);
                try
                {
                    if (!SameShortcut(shell, prior, priorLauncher, priorTarget))
                        throw new IOException("The shortcut changed before repair.");
                    File.Move(temp, destination);
                    File.Delete(prior);
                }
                catch
                {
                    if (File.Exists(prior) && !Attributes(destination).HasValue)
                        File.Move(prior, destination);
                    if (File.Exists(prior))
                        throw new IOException("The prior shortcut was preserved at: " + prior);
                    throw;
                }
            }
            else File.Move(temp, destination); // Never replace a competing desktop file.
        }
        finally
        {
            ReleaseCom(shortcut);
            ReleaseCom(shell);
            if (createdTemp)
            {
                RequireNormalDirectory(stage);
                if (File.Exists(temp)) File.Delete(temp);
                if (!File.Exists(prior)) Directory.Delete(stage, false);
            }
        }
    }

    private static string DesktopFolder()
    {
        return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
    }

    private static void ShowError(string message)
    {
        MessageBox.Show(message, Text("StudyApp Setup", "Εγκατάσταση StudyApp"), MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    private static int Interface(bool verify)
    {
        using (Form form = new Form())
        {
            form.Text = Text("StudyApp Setup", "Εγκατάσταση StudyApp");
            form.StartPosition = FormStartPosition.CenterScreen;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.ClientSize = new Size(620, 460);
            form.AutoScaleMode = AutoScaleMode.Font;
            form.Font = new Font("Segoe UI", 9);
            Label title = new Label { Text = Text("Install StudyApp for Windows", "Εγκατάσταση StudyApp για Windows"), Font = new Font("Segoe UI", 15, FontStyle.Bold) };
            title.SetBounds(24, 20, 572, 36);
            form.Controls.Add(title);
            Label description = new Label { Text = Text("Choose the parent folder. Setup creates StudyApp\\App and a desktop shortcut, without replacing existing files.",
                "Επίλεξε τον γονικό φάκελο. Η εγκατάσταση δημιουργεί StudyApp\\App και συντόμευση στην επιφάνεια εργασίας, χωρίς αντικατάσταση αρχείων.") };
            description.SetBounds(24, 65, 572, 50);
            form.Controls.Add(description);
            TextBox path = new TextBox { Text = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) };
            path.SetBounds(24, 120, 450, 28);
            form.Controls.Add(path);
            Button browse = new Button { Text = Text("Browse", "Αναζήτηση") };
            browse.SetBounds(482, 119, 114, 28);
            browse.Click += delegate {
                using (FolderBrowserDialog dialog = new FolderBrowserDialog())
                {
                    dialog.Description = Text("Choose an existing parent folder", "Επίλεξε υπάρχοντα γονικό φάκελο");
                    if (Directory.Exists(path.Text)) dialog.SelectedPath = path.Text;
                    if (dialog.ShowDialog(form) == DialogResult.OK) path.Text = dialog.SelectedPath;
                }
            };
            form.Controls.Add(browse);
            Label destination = new Label();
            destination.SetBounds(24, 155, 572, 46);
            Action updatePath = delegate {
                try { destination.Text = Text("Setup location: ", "Θέση εγκατάστασης: ") + Path.Combine(path.Text.Trim(), "StudyApp", "App"); }
                catch (ArgumentException) { destination.Text = ""; }
            };
            path.TextChanged += delegate { updatePath(); };
            updatePath();
            form.Controls.Add(destination);
            Label prerequisites = new Label { Text = Text("First launch checks Python and offers missing essentials for approval. Ollama and a small starter model are optional. Git and Node.js are not required. No other downloads begin without approval.",
                "Η πρώτη εκκίνηση ελέγχει την Python και ζητά έγκριση για ό,τι λείπει. Το Ollama και ένα μικρό μοντέλο είναι προαιρετικά. Δεν απαιτούνται Git ή Node.js. Καμία λήψη χωρίς έγκριση.") };
            prerequisites.SetBounds(24, 204, 572, 76);
            form.Controls.Add(prerequisites);
            LinkLabel python = new LinkLabel { Text = Text("Official Python download", "Επίσημη λήψη Python") };
            python.SetBounds(24, 282, 250, 26);
            python.LinkClicked += delegate { try { Process.Start("https://www.python.org/downloads/windows/"); } catch (Exception ex) { ShowError(ex.Message); } };
            form.Controls.Add(python);
            CheckBox launch = new CheckBox { Text = Text("Start StudyApp and check prerequisites after installation", "Εκκίνηση StudyApp και έλεγχος προϋποθέσεων μετά την εγκατάσταση"), Checked = false };
            launch.SetBounds(24, 312, 572, 30);
            form.Controls.Add(launch);
            Button install = new Button { Text = Text("Install", "Εγκατάσταση") };
            install.SetBounds(346, 405, 118, 34);
            Button cancel = new Button { Text = Text("Cancel", "Ακύρωση"), DialogResult = DialogResult.Cancel };
            cancel.SetBounds(472, 405, 124, 34);
            Button existingShortcut = new Button { Text = Text("Create / repair shortcut for existing StudyApp", "Δημιουργία / επιδιόρθωση συντόμευσης StudyApp") };
            existingShortcut.SetBounds(24, 350, 572, 34);
            existingShortcut.Click += delegate {
                try
                {
                    string original = ExistingApp(path.Text.Trim());
                    string launcherName = PrepareReviewedLauncher(original);
                    CreateDesktopShortcut(original, DesktopFolder(), launcherName == Launcher ? null : original, launcherName);
                    MessageBox.Show(form, Text("StudyApp shortcut is ready on your desktop.", "Η συντόμευση StudyApp είναι έτοιμη στην επιφάνεια εργασίας."),
                        Text("StudyApp", "StudyApp"), MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                catch (Exception ex) { ShowError(ex.Message); }
            };
            form.Controls.Add(existingShortcut);
            install.Click += delegate {
                install.Enabled = false;
                string result;
                try { result = Install(path.Text.Trim()); }
                catch (Exception ex) { ShowError(ex.Message); install.Enabled = true; return; }
                string shortcutMessage;
                try
                {
                    CreateDesktopShortcut(result, DesktopFolder());
                    shortcutMessage = Text("\n\nOpen StudyApp on your desktop to start.", "\n\nΆνοιξε το StudyApp από την επιφάνεια εργασίας.");
                }
                catch (Exception ex)
                {
                    shortcutMessage = Text("\n\nDesktop shortcut was not created. Open Start StudyApp Local.bat to start.\n", "\n\nΔεν δημιουργήθηκε συντόμευση. Άνοιξε το Start StudyApp Local.bat για εκκίνηση.\n") + ex.Message;
                }
                MessageBox.Show(form, Text("Installed in:\n", "Εγκαταστάθηκε στον φάκελο:\n") + result + shortcutMessage,
                    Text("Installation complete", "Ολοκλήρωση εγκατάστασης"), MessageBoxButtons.OK, MessageBoxIcon.Information);
                if (launch.Checked)
                {
                    try { Process.Start(new ProcessStartInfo(Path.Combine(result, Launcher)) { WorkingDirectory = result, UseShellExecute = true }); }
                    catch (Exception ex) { ShowError(Text("Installed, but automatic launch failed. Open the start file manually. ", "Η εγκατάσταση ολοκληρώθηκε, αλλά η εκκίνηση απέτυχε. Άνοιξε χειροκίνητα το αρχείο εκκίνησης. ") + ex.Message); }
                }
                form.DialogResult = DialogResult.OK;
                form.Close();
            };
            form.Controls.Add(install);
            form.Controls.Add(cancel);
            form.AcceptButton = install;
            form.CancelButton = cancel;
            if (verify)
                return form.Controls.Count == 11 && form.AcceptButton == install && form.CancelButton == cancel && !launch.Checked && form.Controls.Contains(existingShortcut) ? 0 : 1;
            return form.ShowDialog() == DialogResult.OK ? 0 : 2;
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool verify = args.Length > 0;
        try
        {
            if (args.Length == 2 && args[0] == "--verify-dir")
            {
                Install(args[1]); return 0;
            }
            if (args.Length == 3 && args[0] == "--verify-install-shortcut")
            {
                CreateDesktopShortcut(Install(args[1]), args[2]); return 0;
            }
            if (args.Length == 3 && args[0] == "--verify-repair-shortcut")
            {
                string original = ExistingApp(args[1]);
                string launcherName = PrepareReviewedLauncher(original);
                CreateDesktopShortcut(original, args[2], launcherName == Launcher ? null : original, launcherName);
                return 0;
            }
            if (args.Length == 3 && args[0] == "--verify-shortcut")
            {
                CreateDesktopShortcut(ExistingApp(args[1]), args[2]); return 0;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (args.Length == 1 && args[0] == "--verify-ui")
            {
                int code = Interface(true);
                if (code != 0) return code;
                Greek = !Greek;
                return Interface(true); // Both languages; no write, no actual window shown.
            }
            if (args.Length != 0) throw new ArgumentException("Unsupported setup option.");
            return Interface(false);
        }
        catch (Exception ex)
        {
            if (verify) Console.Error.WriteLine(ex.Message);
            else ShowError(ex.Message);
            return 1;
        }
    }
}
