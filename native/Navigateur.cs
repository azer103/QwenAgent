// Le navigateur intégré : une page WebView2 par onglet, posée sur l'interface à la place qu'elle indique. navigateur.js décide de tout, par une WebSocket locale ; ici, on exécute.
// Sans fenêtre ouverte (il est loin, avec son iPhone), le serveur lance « QwenAgent.exe --navigateur <pid> » : les mêmes pages, hors de l'écran. C# 5.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Navigateur
{
    // L'interface et les pages partagent un seul moteur, donc les mêmes options. Dessiné par la puce du processeur : la mémoire de la carte graphique reste au modèle. CalculateNativeWinOcclusion : une page hors de l'écran doit continuer d'être dessinée pour l'iPhone.
    // Jamais de port de débogage : n'importe quel programme du PC pourrait alors se servir de ses comptes.
    public const string Moteur = "--force_low_power_gpu --process-per-site --disable-features=msWebOOUI,msPdfOOUI,msEdgeShoppingUI,msEdgeSidebarV2,CalculateNativeWinOcclusion";
    readonly Form fen; readonly string adresse, dossier; readonly bool fenetre;
    readonly Dictionary<string, WebView2> pages = new Dictionary<string, WebView2>();
    readonly Dictionary<string, bool> charge = new Dictionary<string, bool>();
    readonly SemaphoreSlim envoi = new SemaphoreSlim(1);
    readonly JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    CoreWebView2Environment env; ClientWebSocket ws; string actif = "", flux = ""; Rectangle place; Region trous; Size tailleFlux = new Size(420, 800); bool vu, plein, fini;
    public Action<string> VersPage = delegate { }; // un message pour l'interface : un raccourci tapé dans une page, une photo de la page
    public Action<bool> PleinEcran = delegate { };
    public Action Interface = delegate { }; // rend le clavier à l'interface
    readonly Dictionary<string, Action<bool, string>> boites = new Dictionary<string, Action<bool, string>>(); int nBoites; // les « OK / Annuler » d'une page, en attente de réponse

    public Navigateur(Form fen, string adresse, string dossier, CoreWebView2Environment env, bool fenetre) { this.fen = fen; this.adresse = adresse; this.dossier = dossier; this.env = env; this.fenetre = fenetre; }

    // Relié au serveur tant que la fenêtre vit. Le serveur repart à neuf : les pages aussi.
    public async void Tourne()
    {
        for (int rates = 0; !fini && !fen.IsDisposed; rates++)
        {
            try
            {
                ws = new ClientWebSocket(); ws.Options.SetRequestHeader("Origin", adresse.TrimEnd('/'));
                await ws.ConnectAsync(new Uri(adresse.Replace("http:", "ws:") + "api/nav/hote" + (fenetre ? "?fenetre" : "")), CancellationToken.None);
                rates = 0; await Lit();
            }
            catch { }
            foreach (var o in new List<string>(pages.Keys)) Ferme(o);
            if (!fenetre && (fini || rates > 4)) { fen.Close(); return; }
            await Task.Delay(1500);
        }
    }
    async Task Lit()
    {
        var b = new byte[65536]; var m = new MemoryStream();
        while (ws.State == WebSocketState.Open)
        {
            var r = await ws.ReceiveAsync(new ArraySegment<byte>(b), CancellationToken.None); if (r.MessageType == WebSocketMessageType.Close) return;
            m.Write(b, 0, r.Count); if (!r.EndOfMessage) continue;
            var x = js.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(m.ToArray())); m.SetLength(0); if (Lis(x, "f") == "fin") { fini = true; return; } Fait(x);
        }
    }
    static string Lis(IDictionary x, string k) { return x.Contains(k) && x[k] != null ? x[k].ToString() : ""; }
    static int Nombre(IDictionary x, string k) { return x.Contains(k) && x[k] != null ? (int)Math.Round(Convert.ToDouble(x[k])) : 0; }
    async void Envoie(string t)
    {
        await envoi.WaitAsync();
        try { if (ws.State == WebSocketState.Open) await ws.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(t)), WebSocketMessageType.Text, true, CancellationToken.None); } catch { } finally { envoi.Release(); }
    }
    void Dit(object o) { Envoie(js.Serialize(o)); }

    async void Fait(Dictionary<string, object> m)
    {
        string o = Lis(m, "o"), r = "true", erreur = null;
        try
        {
            WebView2 w; pages.TryGetValue(o, out w); string f = Lis(m, "f"); if (w == null && f != "cree" && f != "montre" && f != "boite") throw new Exception("onglet fermé"); var c = w == null ? null : w.CoreWebView2;
            switch (f)
            {
                case "cree": await Cree(o); break;
                case "va": c.Navigate(Lis(m, "url")); break;
                case "recule": c.GoBack(); break;
                case "avance": c.GoForward(); break;
                case "recharge": c.Reload(); break;
                case "arrete": c.Stop(); break;
                case "ferme": Ferme(o); break;
                case "montre": actif = o; flux = Lis(m, "flux"); if (flux != "") tailleFlux = new Size(Math.Max(200, Nombre(m, "l")), Math.Max(200, Nombre(m, "h"))); Range(); break;
                case "ecoute": string quoi = Lis(m, "m"); c.GetDevToolsProtocolEventReceiver(quoi).DevToolsProtocolEventReceived += delegate (object s, CoreWebView2DevToolsProtocolEventReceivedEventArgs a) { Envoie("{\"e\":\"cdp\",\"o\":" + js.Serialize(o) + ",\"m\":" + js.Serialize(quoi) + ",\"p\":" + a.ParameterObjectAsJson + "}"); }; break;
                case "cdp": r = await c.CallDevToolsProtocolMethodAsync(Lis(m, "m"), Lis(m, "p")); if (r == "") r = "{}"; break;
                case "boite": Action<bool, string> b; if (boites.TryGetValue(Lis(m, "n"), out b)) { boites.Remove(Lis(m, "n")); b(Lis(m, "v") == "True", Lis(m, "t")); } break;
                case "muet": c.IsMuted = Lis(m, "v") == "True"; Etat(o); break;
                default: throw new Exception("inconnu : " + f);
            }
        }
        catch (Exception e) { erreur = e.Message; }
        if (m.ContainsKey("i")) Envoie("{\"i\":" + m["i"] + (erreur == null ? ",\"r\":" + r : ",\"x\":" + js.Serialize(erreur)) + "}");
    }

    async Task<WebView2> Cree(string o)
    {
        WebView2 w; if (pages.TryGetValue(o, out w)) return w;
        if (env == null) env = await CoreWebView2Environment.CreateAsync(null, dossier, new CoreWebView2EnvironmentOptions(Moteur));
        w = new WebView2 { Visible = false, DefaultBackgroundColor = Color.White, Bounds = new Rectangle(0, 0, 900, 700) }; pages[o] = w; charge[o] = false; fen.Controls.Add(w); var h = w.Handle; // sans poignée, le moteur attendrait qu'elle soit visible
        var opts = env.CreateCoreWebView2ControllerOptions(); opts.ProfileName = "navigateur"; // ses comptes sont à part de l'interface
        await w.EnsureCoreWebView2Async(env, opts); var c = w.CoreWebView2; var s = c.Settings; s.IsStatusBarEnabled = true; s.AreDevToolsEnabled = true; s.IsPasswordAutosaveEnabled = true; s.IsGeneralAutofillEnabled = true; s.AreDefaultScriptDialogsEnabled = false; c.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Auto;
        c.SourceChanged += delegate { Etat(o); }; c.DocumentTitleChanged += delegate { Etat(o); }; c.HistoryChanged += delegate { Etat(o); }; c.FaviconChanged += delegate { Etat(o); }; c.IsDocumentPlayingAudioChanged += delegate { Etat(o); };
        c.NavigationStarting += delegate { charge[o] = true; Etat(o); };
        c.NavigationCompleted += delegate (object x, CoreWebView2NavigationCompletedEventArgs a) { charge[o] = false; Etat(o); Dit(new { e = "fini", o = o, ok = a.IsSuccess }); };
        c.ProcessFailed += delegate (object x, CoreWebView2ProcessFailedEventArgs a) { if (a.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) Dit(new { e = "panne", o = o }); };
        c.WindowCloseRequested += delegate { Dit(new { e = "ferme", o = o }); };
        // Une nouvelle fenêtre devient un onglet, et garde le lien avec celle qui l'ouvre : « Se connecter avec Google » en a besoin.
        c.NewWindowRequested += async delegate (object x, CoreWebView2NewWindowRequestedEventArgs a)
        {
            bool fond = (Control.ModifierKeys & Keys.Control) != 0 && (Control.ModifierKeys & Keys.Shift) == 0 || (Control.MouseButtons & MouseButtons.Middle) != 0; a.Handled = true; var d = a.GetDeferral();
            try { string n = "h" + DateTime.UtcNow.Ticks.ToString("x"); var p = await Cree(n); a.NewWindow = p.CoreWebView2; Dit(new { e = "cree", o = n, de = o, url = a.Uri, fond = fond }); } catch { } finally { d.Complete(); }
        };
        c.ContainsFullScreenElementChanged += delegate { if (o != actif) return; plein = c.ContainsFullScreenElement; PleinEcran(plein); Range(); };
        c.DownloadStarting += delegate (object x, CoreWebView2DownloadStartingEventArgs a)
        {
            if (!fenetre) a.Handled = true; var op = a.DownloadOperation; op.StateChanged += delegate { if (op.State == CoreWebView2DownloadState.Completed) Dit(new { e = "recu", o = o, path = op.ResultFilePath }); };
        };
        // Une boîte de la page se montre dans QwenAgent, donc aussi sur l'iPhone. Une page qu'il ne regarde pas n'obtient ni micro, ni caméra, ni position.
        c.ScriptDialogOpening += delegate (object x, CoreWebView2ScriptDialogOpeningEventArgs a)
        {
            var d = a.GetDeferral(); string n = "b" + ++nBoites; boites[n] = delegate (bool oui, string t) { try { if (oui) { if (a.Kind == CoreWebView2ScriptDialogKind.Prompt) a.ResultText = t; a.Accept(); } d.Complete(); } catch { } };
            Dit(new { e = "boite", o = o, n = n, genre = a.Kind.ToString().ToLowerInvariant(), texte = a.Message, defaut = a.DefaultText });
        };
        c.PermissionRequested += delegate (object x, CoreWebView2PermissionRequestedEventArgs a) { if (fenetre && vu && o == actif) return; a.State = CoreWebView2PermissionState.Deny; a.SavesInProfile = false; };
        // Les raccourcis de l'interface marchent aussi quand la page a le clavier.
        w.KeyDown += delegate (object x, KeyEventArgs a)
        {
            bool nous = a.Control && !a.Alt && (Array.IndexOf(new[] { Keys.T, Keys.W, Keys.L, Keys.K, Keys.N, Keys.J, Keys.B, Keys.Tab, Keys.Oemtilde }, a.KeyCode) >= 0 || a.KeyCode >= Keys.D1 && a.KeyCode <= Keys.D9) || a.Alt && (a.KeyCode == Keys.D);
            if (!nous) return; a.Handled = true; VersPage(js.Serialize(new { touche = new { k = a.KeyCode == Keys.Tab ? "Tab" : a.KeyCode >= Keys.D1 && a.KeyCode <= Keys.D9 ? ((int)a.KeyCode - (int)Keys.D0).ToString() : a.KeyCode.ToString().ToLowerInvariant(), ctrl = a.Control, maj = a.Shift, alt = a.Alt } }));
        };
        Range(); return w;
    }
    void Etat(string o)
    {
        WebView2 w; if (!pages.TryGetValue(o, out w) || w.CoreWebView2 == null) return; var c = w.CoreWebView2;
        Dit(new { e = "etat", o = o, url = c.Source, titre = c.DocumentTitle, ico = c.FaviconUri, avant = c.CanGoForward, arriere = c.CanGoBack, charge = charge[o], son = c.IsDocumentPlayingAudio, muet = c.IsMuted });
    }
    void Ferme(string o) { WebView2 w; if (!pages.TryGetValue(o, out w)) return; pages.Remove(o); charge.Remove(o); if (o == actif && plein) { plein = false; PleinEcran(false); } fen.Controls.Remove(w); w.Dispose(); }

    // Une seule page se voit : celle de l'onglet actif, à la place dite par l'interface. Celle que l'iPhone regarde est dessinée à côté de la fenêtre, à sa taille. Les autres dorment au bout d'une minute.
    void Range()
    {
        foreach (var p in pages)
        {
            var w = p.Value; if (p.Key == actif && vu && fenetre || p.Key == actif && plein) { var r = plein ? fen.ClientRectangle : place; if (w.Bounds != r) w.Bounds = r; w.Region = plein || trous == null ? null : trous.Clone(); Montre(w, true); w.BringToFront(); }
            else if (p.Key == flux) { w.Region = null; w.Bounds = new Rectangle(fenetre ? fen.ClientSize.Width + 50 : 0, 0, tailleFlux.Width, tailleFlux.Height); Montre(w, true); }
            else Montre(w, false);
        }
    }
    void Montre(WebView2 w, bool oui)
    {
        if (w.CoreWebView2 == null) return; if (oui) { if (w.CoreWebView2.IsSuspended) w.CoreWebView2.Resume(); w.CoreWebView2.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; w.Visible = true; return; }
        if (!w.Visible) return; w.Visible = false; var t = new System.Windows.Forms.Timer { Interval = 60000 };
        t.Tick += async delegate { t.Dispose(); try { if (!w.IsDisposed && !w.Visible && !w.CoreWebView2.IsDocumentPlayingAudio) { w.CoreWebView2.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; await w.CoreWebView2.TrySuspendAsync(); } } catch { } }; t.Start();
    }

    // Ce que dit l'interface : la place de la page, en vrais pixels ; ou une photo de la page, à montrer sous un menu qui passerait derrière.
    public async void Page(IDictionary n)
    {
        if (n.Contains("photo"))
        {
            WebView2 w; string u = ""; if (pages.TryGetValue(actif, out w) && w.CoreWebView2 != null) try { using (var m = new MemoryStream()) { await w.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Jpeg, m); u = "data:image/jpeg;base64," + Convert.ToBase64String(m.ToArray()); } } catch { }
            VersPage(js.Serialize(new { photo = u, n = n["photo"] })); return;
        }
        if (n.Contains("page")) { Interface(); return; }
        if (n.Contains("clavier")) { WebView2 w; if (pages.TryGetValue(actif, out w)) w.Focus(); return; }
        vu = Lis(n, "vu") == "True"; if (vu) place = new Rectangle(Nombre(n, "x"), Nombre(n, "y"), Math.Max(1, Nombre(n, "l")), Math.Max(1, Nombre(n, "h")));
        // Les menus ouverts par-dessus : on découpe la page à leur place, coins ronds compris.
        trous = null; var l = n.Contains("trous") ? n["trous"] as IEnumerable : null;
        if (l != null) foreach (IList t in l) { if (trous == null) trous = new Region(new Rectangle(Point.Empty, place.Size)); trous.Exclude(Arrondi(Entier(t[0]), Entier(t[1]), Entier(t[2]), Entier(t[3]), Entier(t[4]))); }
        Range();
    }
    static int Entier(object o) { return Convert.ToInt32(o); }
    static GraphicsPath Arrondi(int x, int y, int l, int h, int r)
    {
        var p = new GraphicsPath(); int d = Math.Max(1, Math.Min(2 * r, Math.Min(l, h))); if (l < 1 || h < 1) return p;
        p.AddArc(x, y, d, d, 180, 90); p.AddArc(x + l - d, y, d, d, 270, 90); p.AddArc(x + l - d, y + h - d, d, d, 0, 90); p.AddArc(x, y + h - d, d, d, 90, 90); p.CloseFigure(); return p;
    }
    public void Taille() { if (plein) Range(); }
}

// Les pages sans fenêtre, pour l'iPhone et pour l'agent quand QwenAgent est fermé.
class Coulisses : Form
{
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000080; return p; } } // ni dans la barre des tâches ni dans Alt+Tab, et jamais devant
    public Coulisses(string adresse, string dossier, int serveur)
    {
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(-32000, -32000, 1100, 1000); Text = "QwenAgent, navigateur";
        Load += delegate { new Navigateur(this, adresse, dossier, null, false).Tourne(); };
        try { var p = Process.GetProcessById(serveur); p.EnableRaisingEvents = true; p.Exited += delegate { try { BeginInvoke((Action)Close); } catch { } }; } catch { }
    }
}
