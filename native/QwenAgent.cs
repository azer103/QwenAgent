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
using System.Collections;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);

    [STAThread]
    static void Main(string[] args)
    {
        int port = Array.IndexOf(args, "--port"); if (port >= 0) MainForm.Url = "http://127.0.0.1:" + int.Parse(args[port + 1]) + "/"; // une copie d'essai, à côté de la vraie
        int nav = Array.IndexOf(args, "--navigateur"); // les pages du navigateur intégré, sans fenêtre : voir Navigateur.cs
        if (nav >= 0)
        {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
            Application.Run(new Coulisses(MainForm.Url, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data", "webview"), int.Parse(args[nav + 1]))); return;
        }
        bool first;
        var mutex = new Mutex(true, "QwenAgent.Fenetre" + (port >= 0 ? args[port + 1] : ""), out first);
        if (!first)
        {   // Déjà ouvert : on ramène la fenêtre existante au premier plan.
            IntPtr h = FindWindow(null, "QwenAgent");
            if (h != IntPtr.Zero) { if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
            return;
        }
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } // net sur les deux écrans, même s'ils n'ont pas la même échelle
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
        GC.KeepAlive(mutex);
    }
}

class MainForm : Form
{
    public static string Url = "http://127.0.0.1:7777/";
    readonly string dir = AppDomain.CurrentDomain.BaseDirectory;
    readonly WebView2 web;
    readonly JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    Navigateur nav; Rectangle avant; bool plein, bouge;

    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int i, uint dpi);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr a, IntPtr b);
    [DllImport("user32.dll")] static extern bool FlashWindow(IntPtr h, bool oui);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);

    public MainForm()
    {
        Text = "QwenAgent";
        BackColor = Color.FromArgb(18, 18, 22);
        try { Icon = new Icon(Path.Combine(dir, "icon.ico")); } catch { }
        Size = new Size(1380, 900);
        MinimumSize = new Size(420, 520);
        StartPosition = FormStartPosition.CenterScreen;
        CommeAvant();
        web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(web);
        Load += async delegate { await Init(); };
        FormClosing += delegate { Retient(); Post("api/window-closed"); };
    }

    // La fenêtre revient où elle était, si cet écran est toujours branché.
    string Place { get { return Path.Combine(dir, "data", "fenetre.txt"); } }
    void CommeAvant()
    {
        try
        {
            var n = Array.ConvertAll(File.ReadAllText(Place).Split(' '), int.Parse); var r = new Rectangle(n[0], n[1], n[2], n[3]);
            foreach (var e in Screen.AllScreens) if (e.WorkingArea.IntersectsWith(Rectangle.Inflate(r, -60, -60))) { StartPosition = FormStartPosition.Manual; Bounds = r; if (n[4] == 1) WindowState = FormWindowState.Maximized; return; }
        }
        catch { }
    }
    void Retient() { try { var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; File.WriteAllText(Place, string.Join(" ", r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized ? 1 : 0)); } catch { } }

    // La page dessine elle-même sa barre de titre ; les bords, l'ombre et l'ancrage restent ceux de Windows.
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x83 && m.WParam != IntPtr.Zero && FormBorderStyle != FormBorderStyle.None) // WM_NCCALCSIZE
        {
            int haut = Marshal.ReadInt32(m.LParam, 4); base.WndProc(ref m); uint dpi = GetDpiForWindow(Handle);
            Marshal.WriteInt32(m.LParam, 4, haut + (IsZoomed(Handle) ? GetSystemMetricsForDpi(33, dpi) + GetSystemMetricsForDpi(92, dpi) : 0)); return; // agrandie, Windows la fait dépasser de l'écran
        }
        if (m.Msg == 0x2E0) { var r = m.LParam; SetWindowPos(Handle, IntPtr.Zero, Marshal.ReadInt32(r), Marshal.ReadInt32(r, 4), Marshal.ReadInt32(r, 8) - Marshal.ReadInt32(r), Marshal.ReadInt32(r, 12) - Marshal.ReadInt32(r, 4), 0x14); } // elle passe sur un écran d'une autre échelle
        bool deja = bouge; bouge = deja || m.Msg == 0x47; base.WndProc(ref m); bouge = deja; // WM_WINDOWPOSCHANGED, et ce qu'il entraîne
    }
    // Au retour d'un agrandissement, WinForms redonne une taille où il compte sa barre de titre : la fenêtre grandirait à chaque fois. Windows l'a déjà bien remise.
    protected override void SetBoundsCore(int x, int y, int l, int h, BoundsSpecified quoi) { if (bouge) return; base.SetBoundsCore(x, y, l, h, quoi); }
    void VersPage(string t) { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(t); }
    void DePage(string t)
    {
        IDictionary m = js.Deserialize<System.Collections.Generic.Dictionary<string, object>>(t); if (m.Contains("nav")) { if (nav != null) nav.Page((IDictionary)m["nav"]); return; }
        switch (m["fen"] as string)
        {
            case "reduit": WindowState = FormWindowState.Minimized; break;
            case "agrandit": WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
            case "ferme": Close(); break;
            case "haut": ReleaseCapture(); SendMessage(Handle, 0xA1, (IntPtr)12, IntPtr.Zero); break; // tirer le bord du haut
            case "pret": VersPage("{\"max\":" + (WindowState == FormWindowState.Maximized ? "true" : "false") + "}"); break;
            case "appelle": // une tâche est finie, ou attend sa réponse
                if (ActiveForm == this) break; FlashWindow(Handle, true); var i = new NotifyIcon { Icon = Icon, Visible = true, Text = "QwenAgent" };
                i.BalloonTipClicked += delegate { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); }; i.ShowBalloonTip(6000, (string)m["titre"], (string)m["texte"], ToolTipIcon.None);
                var fin = new System.Windows.Forms.Timer { Interval = 15000 }; fin.Tick += delegate { fin.Dispose(); i.Dispose(); }; fin.Start(); break;
        }
    }
    // Une vidéo, ou F11 : toute la surface de l'écran.
    void Plein(bool oui)
    {
        if (oui == plein) return; plein = oui; if (oui) { avant = WindowState == FormWindowState.Maximized ? Rectangle.Empty : Bounds; WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; }
        else { WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.Sizable; if (avant == Rectangle.Empty) WindowState = FormWindowState.Maximized; else Bounds = avant; }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = 1; DwmSetWindowAttribute(Handle, 20, ref on, 4); // barre de titre sombre
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27); // Windows refait le cadre, sans sa barre de titre
    }

    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

    // Réduite, la fenêtre part en -32000 ; au retour, la page restait décalée d'autant (écran vide). On la remet en place.
    protected override void OnSizeChanged(EventArgs e) { base.OnSizeChanged(e); FixPage(); if (web != null && web.CoreWebView2 != null) { DePage("{\"fen\":\"pret\"}"); if (nav != null) nav.Taille(); } }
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
        var opts = new CoreWebView2EnvironmentOptions(Navigateur.Moteur);
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dir, "data", "webview"), opts);
        await web.EnsureCoreWebView2Async(env);
        var s = web.CoreWebView2.Settings;
        s.AreDevToolsEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        // Les liens s'ouvrent dans le navigateur intégré.
        web.CoreWebView2.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs a)
        {
            a.Handled = true; if (!a.Uri.StartsWith("file:")) { VersPage(js.Serialize(new { ouvre = a.Uri })); return; }
            try { Process.Start(new ProcessStartInfo(a.Uri) { UseShellExecute = true }); } catch { }
        };
        web.CoreWebView2.ContainsFullScreenElementChanged += delegate { Plein(web.CoreWebView2.ContainsFullScreenElement); };
        s.IsNonClientRegionSupportEnabled = true; // la barre de titre dessinée par la page déplace la fenêtre
        web.CoreWebView2.WebMessageReceived += delegate (object o, CoreWebView2WebMessageReceivedEventArgs a) { if (a.Source.StartsWith(Url)) DePage(a.WebMessageAsJson); };
        nav = new Navigateur(this, Url, null, env, true) { VersPage = VersPage, PleinEcran = Plein, Interface = delegate { web.Focus(); } };
        // Serveur arrêté ou page plantée : on relance le serveur et on recharge, au lieu de rester sur un écran vide.
        web.CoreWebView2.NavigationCompleted += async delegate (object o, CoreWebView2NavigationCompletedEventArgs a)
        {
            if (a.IsSuccess || !web.CoreWebView2.Source.StartsWith(Url)) return;
            await Reconnect();
        };
        web.CoreWebView2.ProcessFailed += async delegate { await Reconnect(); };
        web.CoreWebView2.NavigateToString("<html><body style='background:" + "#121216;color:#a3a3b0" + ";font:15px Segoe UI;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'>QwenAgent…</body></html>");
        for (int i = 0; i < 80 && !await Task.Run(() => Ping()); i++) await Task.Delay(400);
        web.CoreWebView2.Navigate(Url); if (nav != null) nav.Tourne();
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
        var psi = new ProcessStartInfo(File.Exists(Path.Combine(dir, "data", "node", "node.exe")) ? Path.Combine(dir, "data", "node", "node.exe") : "node", "server.js --no-window") { WorkingDirectory = dir, CreateNoWindow = true, UseShellExecute = false };
        try { Process.Start(psi); }
        catch (Exception ex) { MessageBox.Show((System.Globalization.CultureInfo.CurrentCulture.Name.StartsWith("fr") ? "Impossible de lancer Node.js (est-il installé ?)\n" : "Node.js could not be started (is it installed?)\n") + ex.Message, "QwenAgent"); }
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
