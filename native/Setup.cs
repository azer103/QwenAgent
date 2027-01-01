// QwenAgent-Setup.exe : télécharge l'appli dans le dossier de l'utilisateur, puis lance install.ps1. Compilé par .github/workflows/release.yml.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;

static class Setup
{
    static int Main()
    {
        Console.Title = "QwenAgent";
        int code = 1;
        try { code = Installe(); }
        catch (Exception e) { Console.WriteLine("\n  STOP  " + e.Message + "\n  Check the connection, then open this file again."); }
        if (Environment.GetEnvironmentVariable("QA_YES") == null) { Console.WriteLine("\nPress Enter to close this window."); Console.ReadLine(); }
        return code;
    }

    static int Installe()
    {
        string app = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "QwenAgent");
        if (!File.Exists(Path.Combine(app, "server.js")))
        {
            Console.WriteLine("Downloading QwenAgent into " + app);
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            byte[] zip = new WebClient().DownloadData("https://github.com/azer103/QwenAgent/archive/refs/heads/main.zip");
            using (var archive = new ZipArchive(new MemoryStream(zip)))
                // server.js en dernier : c'est lui qui dit que l'appli est entière
                foreach (var f in archive.Entries.Where(x => x.Name != "").OrderBy(x => x.FullName.EndsWith("-main/server.js")))
                {
                    string vers = Path.Combine(app, f.FullName.Substring(f.FullName.IndexOf('/') + 1).Replace('/', '\\'));
                    Directory.CreateDirectory(Path.GetDirectoryName(vers));
                    f.ExtractToFile(vers, true);
                }
        }
        var p = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + Path.Combine(app, "install.ps1") + "\"") { UseShellExecute = false };
        using (var ps = Process.Start(p)) { ps.WaitForExit(); return ps.ExitCode; }
    }
}
