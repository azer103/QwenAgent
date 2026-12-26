// Terminal.exe <colonnes> <lignes> <dossier> <commande…> : un vrai terminal de Windows (ConPTY), piloté par atelier.js. C# 5.
// Sortie : ce que dessine le terminal, tel quel. Entrée : des trames « type (1 octet), longueur (4), contenu ». D : des touches ; T : une taille (colonnes puis lignes, 2 octets chacune).
// L'entrée se ferme quand le serveur s'arrête : le terminal et ce qu'il fait tourner s'arrêtent aussi.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

static class Terminal
{
    [StructLayout(LayoutKind.Sequential)] struct COORD { public short X, Y; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFO { public int cb; public string r1, bureau, titre; public int x, y, l, h, lc, hc, remplit, drapeaux; public short montre, r2; public IntPtr r3, entree, sortie, erreur; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFOEX { public STARTUPINFO s; public IntPtr attributs; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr processus, fil; public int pid, tid; }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CreatePipe(out SafeFileHandle lit, out SafeFileHandle ecrit, IntPtr s, int t);
    [DllImport("kernel32.dll")] static extern int CreatePseudoConsole(COORD t, SafeFileHandle entree, SafeFileHandle sortie, uint f, out IntPtr pc);
    [DllImport("kernel32.dll")] static extern int ResizePseudoConsole(IntPtr pc, COORD t);
    [DllImport("kernel32.dll")] static extern void ClosePseudoConsole(IntPtr pc);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr l, int n, int f, ref IntPtr t);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr l, uint f, IntPtr a, IntPtr v, IntPtr t, IntPtr r1, IntPtr r2);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr s1, IntPtr s2, bool herite, uint f, IntPtr env, string dossier, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);

    static int Main(string[] a)
    {
        SafeFileHandle entree, touches, dessin, sortie; IntPtr pc;
        if (!CreatePipe(out entree, out touches, IntPtr.Zero, 0) || !CreatePipe(out dessin, out sortie, IntPtr.Zero, 0)) return 91;
        if (CreatePseudoConsole(new COORD { X = short.Parse(a[0]), Y = short.Parse(a[1]) }, entree, sortie, 0, out pc) != 0) return 92;
        entree.Dispose(); sortie.Dispose();
        IntPtr taille = IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref taille); IntPtr liste = Marshal.AllocHGlobal(taille);
        if (!InitializeProcThreadAttributeList(liste, 1, 0, ref taille) || !UpdateProcThreadAttribute(liste, 0, (IntPtr)0x00020016, pc, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero)) return 93;
        var si = new STARTUPINFOEX(); si.s.cb = Marshal.SizeOf(typeof(STARTUPINFOEX)); si.s.drapeaux = 0x100; si.attributs = liste; // 0x100 : ses entrées-sorties sont celles du terminal, pas les nôtres
        PROCESS_INFORMATION pi; if (!CreateProcess(null, new StringBuilder(string.Join(" ", a, 3, a.Length - 3)), IntPtr.Zero, IntPtr.Zero, false, 0x00080000, IntPtr.Zero, a[2], ref si, out pi)) { Console.Error.Write(Marshal.GetLastWin32Error()); ClosePseudoConsole(pc); return 94; }

        var lit = new Thread(delegate ()
        {
            var f = new FileStream(dessin, FileAccess.Read, 1); var s = Console.OpenStandardOutput(); var b = new byte[32768];
            try { for (int n; (n = f.Read(b, 0, b.Length)) > 0;) { s.Write(b, 0, n); s.Flush(); } } catch (IOException) { }
        });
        lit.Start();
        var ecrit = new Thread(delegate ()
        {
            var e = Console.OpenStandardInput(); var f = new FileStream(touches, FileAccess.Write, 1); var t = new byte[5];
            try
            {
                while (Lis(e, t, 5))
                {
                    var b = new byte[BitConverter.ToInt32(t, 1)]; if (!Lis(e, b, b.Length)) break;
                    if (t[0] == 'T') ResizePseudoConsole(pc, new COORD { X = BitConverter.ToInt16(b, 0), Y = BitConverter.ToInt16(b, 2) }); else { f.Write(b, 0, b.Length); f.Flush(); }
                }
            }
            catch (IOException) { }
            Fin(pc); Environment.Exit(0);
        });
        ecrit.IsBackground = true; ecrit.Start();
        WaitForSingleObject(pi.processus, 0xFFFFFFFF); uint code; GetExitCodeProcess(pi.processus, out code);
        Fin(pc); lit.Join(2000); return (int)code;
    }
    static int fini;
    static void Fin(IntPtr pc) { if (Interlocked.Exchange(ref fini, 1) == 0) ClosePseudoConsole(pc); }
    static bool Lis(Stream s, byte[] b, int n) { for (int i = 0; i < n;) { int k = s.Read(b, i, n - i); if (k <= 0) return false; i += k; } return true; }
}
