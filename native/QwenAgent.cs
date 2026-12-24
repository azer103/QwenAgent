// QwenAgent.exe : fenêtre native (WebView2) qui démarre le serveur Node et affiche l'interface.
// Compilé avec le compilateur C# livré avec Windows : voir build.ps1 (C# 5, donc pas de $"" ni de ?.).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);

    [STAThread]
    static void Main()
    {
        bool first;
        var mutex = new Mutex(true, "QwenAgent.Fenetre", out first);
        if (!first)
        {   // Déjà ouvert : on ramène la fenêtre existante au premier plan.
            IntPtr h = FindWindow(null, "QwenAgent");
            if (h != IntPtr.Zero) { ShowWindow(h, 9); SetForegroundWindow(h); }
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
        GC.KeepAlive(mutex);
    }
}

class MainForm : Form
{
    const string Url = "http://127.0.0.1:7777/";
    readonly string dir = AppDomain.CurrentDomain.BaseDirectory;
    readonly WebView2 web;

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);

    public MainForm()
    {
        Text = "QwenAgent";
        BackColor = Color.FromArgb(27, 27, 29);
        try { Icon = new Icon(Path.Combine(dir, "icon.ico")); } catch { }
        Size = new Size(1380, 900);
        MinimumSize = new Size(420, 520);
        StartPosition = FormStartPosition.CenterScreen;
        web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(web);
        Load += async delegate { await Init(); };
        FormClosing += delegate { Post("api/window-closed"); };
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = 1; DwmSetWindowAttribute(Handle, 20, ref on, 4); // barre de titre sombre
    }

    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

    // Réduite, la fenêtre part en -32000 ; au retour, la page restait décalée d'autant (écran vide). On la remet en place.
    protected override void OnSizeChanged(EventArgs e) { base.OnSizeChanged(e); FixPage(); }
    protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); FixPage(); }
    protected override void OnActivated(EventArgs e) { base.OnActivated(e); FixPage(); }
    void FixPage()
    {
        if (web == null || !IsHandleCreated || WindowState == FormWindowState.Minimized) return;
        BeginInvoke((Action)delegate
        {
            if (WindowState == FormWindowState.Minimized || !web.IsHandleCreated) return;
            SetWindowPos(web.Handle, IntPtr.Zero, 0, 0, ClientSize.Width, ClientSize.Height, 0x0014); // sans changer l'ordre ni le focus
        });
    }

    async Task Init()
    {
        StartServer();
        // Moteur réduit au minimum : une seule page locale à afficher, donc peu de RAM.
        var opts = new CoreWebView2EnvironmentOptions("--renderer-process-limit=1 --disable-gpu --disable-background-networking --js-flags=--max-old-space-size=96");
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dir, "data", "webview"), opts);
        await web.EnsureCoreWebView2Async(env);
        var s = web.CoreWebView2.Settings;
        s.AreDevToolsEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        // Les liens externes s'ouvrent dans le navigateur habituel, pas dans l'appli.
        web.CoreWebView2.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs a)
        {
            a.Handled = true;
            try { Process.Start(new ProcessStartInfo(a.Uri) { UseShellExecute = true }); } catch { }
        };
        // Serveur arrêté ou page plantée : on relance le serveur et on recharge, au lieu de rester sur un écran vide.
        web.CoreWebView2.NavigationCompleted += async delegate (object o, CoreWebView2NavigationCompletedEventArgs a)
        {
            if (a.IsSuccess || !web.CoreWebView2.Source.StartsWith(Url)) return;
            await Reconnect();
        };
        web.CoreWebView2.ProcessFailed += async delegate { await Reconnect(); };
        web.CoreWebView2.NavigateToString("<html><body style='background:#1b1b1d;color:#8f8f95;font:15px Segoe UI;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'>Démarrage de QwenAgent…</body></html>");
        for (int i = 0; i < 80 && !await Task.Run(() => Ping()); i++) await Task.Delay(400);
        web.CoreWebView2.Navigate(Url);
    }

    bool reconnecting;
    async Task Reconnect()
    {
        if (reconnecting) return; reconnecting = true;
        StartServer();
        for (int i = 0; i < 80 && !await Task.Run(() => Ping()); i++) await Task.Delay(400);
        reconnecting = false;
        web.CoreWebView2.Navigate(Url);
    }

    void StartServer()
    {
        if (Ping()) return;
        var psi = new ProcessStartInfo("node", "server.js --no-window") { WorkingDirectory = dir, CreateNoWindow = true, UseShellExecute = false };
        try { Process.Start(psi); }
        catch (Exception ex) { MessageBox.Show("Impossible de lancer Node.js (est-il installé ?)\n" + ex.Message, "QwenAgent"); }
    }

    static bool Ping()
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Url + "api/ping"); r.Timeout = 1500;
            using (var resp = (HttpWebResponse)r.GetResponse()) return resp.StatusCode == HttpStatusCode.OK;
        }
        catch { return false; }
    }

    static void Post(string path)
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Url + path);
            r.Method = "POST"; r.Timeout = 2000; r.ContentType = "application/json"; r.ContentLength = 2;
            using (var st = r.GetRequestStream()) st.Write(new byte[] { 123, 125 }, 0, 2);
            r.GetResponse().Close();
        }
        catch { }
    }
}
