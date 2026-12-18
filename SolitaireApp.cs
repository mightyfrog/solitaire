using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SolitaireDesktop
{
    internal static class NativeMethods
    {
        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        internal static extern IntPtr LoadLibrary(string lpFileName);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        internal static extern bool SetDllDirectory(string lpPathName);
    }

    internal static class EmbeddedBootstrap
    {
        private static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "ClassicSolitaire"
        );

        internal static string GetDataDir()
        {
            return DataDir;
        }

        internal static void Register()
        {
            AppDomain.CurrentDomain.AssemblyResolve += ResolveEmbeddedAssembly;
            EnsureNativeWebView2Loader();
        }

        private static Assembly ResolveEmbeddedAssembly(object sender, ResolveEventArgs args)
        {
            try
            {
                string shortName = new AssemblyName(args.Name).Name;
                string resourceName = shortName + ".dll";
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
                {
                    if (stream == null) return null;
                    byte[] bytes = new byte[stream.Length];
                    int offset = 0;
                    while (offset < bytes.Length)
                    {
                        int read = stream.Read(bytes, offset, bytes.Length - offset);
                        if (read <= 0) break;
                        offset += read;
                    }
                    return Assembly.Load(bytes);
                }
            }
            catch
            {
                return null;
            }
        }

        private static void EnsureNativeWebView2Loader()
        {
            try
            {
                string appDirLoader = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "WebView2Loader.dll");
                if (File.Exists(appDirLoader))
                {
                    NativeMethods.LoadLibrary(appDirLoader);
                    return;
                }

                string runtimeDir = Path.Combine(DataDir, "runtime");
                string targetPath = Path.Combine(runtimeDir, "WebView2Loader.dll");
                if (ExtractResourceIfChanged("WebView2Loader.dll", targetPath) || File.Exists(targetPath))
                {
                    NativeMethods.SetDllDirectory(runtimeDir);
                    NativeMethods.LoadLibrary(targetPath);
                }
            }
            catch
            {
                // Let default DLL probing attempt fallback if anything fails
            }
        }

        internal static string ResolveWebContentDir()
        {
            // If index.html is placed alongside the executable (development folder), serve directly from disk.
            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (File.Exists(Path.Combine(appDir, "index.html")))
            {
                return appDir;
            }

            // Standalone single-EXE mode: extract embedded web assets to LocalAppData\ClassicSolitaire\www
            string wwwDir = Path.Combine(DataDir, "www");
            Directory.CreateDirectory(wwwDir);
            string[] webResources = new[]
            {
                "index.html",
                "style.css",
                "cards-art.js",
                "solitaire.js",
                "solitaire.ico"
            };
            foreach (string res in webResources)
            {
                ExtractResourceIfChanged(res, Path.Combine(wwwDir, res));
            }
            return wwwDir;
        }

        internal static Icon LoadEmbeddedIcon()
        {
            try
            {
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("solitaire.ico"))
                {
                    if (stream != null)
                    {
                        return new Icon(stream);
                    }
                }
            }
            catch
            {
                // Fall back to file or executable icon
            }

            try
            {
                string icoPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "solitaire.ico");
                if (File.Exists(icoPath))
                {
                    return new Icon(icoPath);
                }
                return Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                return null;
            }
        }

        private static bool ExtractResourceIfChanged(string resourceName, string targetPath)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
            {
                if (stream == null) return false;

                byte[] desired = new byte[stream.Length];
                int offset = 0;
                while (offset < desired.Length)
                {
                    int read = stream.Read(desired, offset, desired.Length - offset);
                    if (read <= 0) break;
                    offset += read;
                }

                Directory.CreateDirectory(Path.GetDirectoryName(targetPath));

                if (File.Exists(targetPath))
                {
                    try
                    {
                        byte[] existing = File.ReadAllBytes(targetPath);
                        if (existing.Length == desired.Length && BytesEqual(existing, desired))
                        {
                            return true;
                        }
                    }
                    catch
                    {
                        // Overwrite if read check fails
                    }
                }

                string tmpPath = targetPath + ".tmp";
                File.WriteAllBytes(tmpPath, desired);
                if (File.Exists(targetPath))
                {
                    try
                    {
                        File.Copy(tmpPath, targetPath, true);
                        File.Delete(tmpPath);
                    }
                    catch
                    {
                        // File may already be loaded by another instance; keep existing file
                        try { File.Delete(tmpPath); } catch { }
                    }
                }
                else
                {
                    File.Move(tmpPath, targetPath);
                }
                return true;
            }
        }

        private static bool BytesEqual(byte[] a, byte[] b)
        {
            for (int i = 0; i < a.Length; i++)
            {
                if (a[i] != b[i]) return false;
            }
            return true;
        }
    }

    internal sealed class SolitaireForm : Form
    {
        private readonly WebView2 webView;
        private readonly string dataDir;
        private readonly string settingsFilePath;
        private readonly string sessionFilePath;
        private readonly string statsFilePath;
        private readonly string windowFilePath;
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
        private bool currentGameInProgress = false;
        private bool currentSaveGameOnExit = true;

        public SolitaireForm()
        {
            dataDir = EmbeddedBootstrap.GetDataDir();
            settingsFilePath = Path.Combine(dataDir, "settings.json");
            sessionFilePath = Path.Combine(dataDir, "session.json");
            statsFilePath = Path.Combine(dataDir, "stats.json");
            windowFilePath = Path.Combine(dataDir, "window.json");

            float dpiScale = 1f;
            using (Graphics g = CreateGraphics())
            {
                dpiScale = g.DpiX / 96f;
            }

            Text = "Solitaire";
            // Exact fit for 7 columns (71x96 cards) + theoretical max tableau height (6 face-down + 13 face-up K..A)
            ClientSize = new Size((int)Math.Round(588 * dpiScale), (int)Math.Round(472 * dpiScale));
            MinimumSize = new Size((int)Math.Round(480 * dpiScale), (int)Math.Round(390 * dpiScale));
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(0, 128, 0);

            RestoreWindowState();

            Icon appIcon = EmbeddedBootstrap.LoadEmbeddedIcon();
            if (appIcon != null)
            {
                Icon = appIcon;
            }

            webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(0, 128, 0)
            };
            Controls.Add(webView);

            Load += async (sender, args) => await InitializeWebViewAsync();
            FormClosing += (sender, args) =>
            {
                RecordAbandonedLossOnCloseIfNeeded();
                SaveWindowState();
            };
        }

        private void RestoreWindowState()
        {
            try
            {
                if (!File.Exists(windowFilePath)) return;
                string raw = File.ReadAllText(windowFilePath, Encoding.UTF8);
                var data = serializer.Deserialize<Dictionary<string, object>>(raw);
                if (data == null) return;
                if (!data.ContainsKey("version") || Convert.ToInt32(data["version"]) < 5) return;

                if (data.ContainsKey("width") && data.ContainsKey("height"))
                {
                    int w = Convert.ToInt32(data["width"]);
                    int h = Convert.ToInt32(data["height"]);
                    if (w >= MinimumSize.Width && h >= MinimumSize.Height && w <= 4096 && h <= 4096)
                    {
                        ClientSize = new Size(w, h);
                    }
                }

                if (data.ContainsKey("maximized") && Convert.ToBoolean(data["maximized"]))
                {
                    WindowState = FormWindowState.Maximized;
                }
            }
            catch
            {
                // Ignore corrupted window state
            }
        }

        private void RecordAbandonedLossOnCloseIfNeeded()
        {
            if (!currentGameInProgress || currentSaveGameOnExit) return;
            try
            {
                currentGameInProgress = false;
                int gamesPlayed = 0;
                int gamesWon = 0;
                int bestStreak = 0;
                string raw = LoadValidatedJsonFile(statsFilePath);
                if (!string.IsNullOrEmpty(raw))
                {
                    var parsed = serializer.Deserialize<Dictionary<string, object>>(raw);
                    if (parsed != null)
                    {
                        if (parsed.ContainsKey("gamesPlayed")) gamesPlayed = Math.Max(0, Convert.ToInt32(parsed["gamesPlayed"]));
                        if (parsed.ContainsKey("gamesWon")) gamesWon = Math.Max(0, Convert.ToInt32(parsed["gamesWon"]));
                        if (parsed.ContainsKey("bestStreak")) bestStreak = Math.Max(0, Convert.ToInt32(parsed["bestStreak"]));
                    }
                }
                gamesPlayed += 1;
                if (gamesWon > gamesPlayed) gamesWon = gamesPlayed;
                var updated = new Dictionary<string, object>
                {
                    { "gamesPlayed", gamesPlayed },
                    { "gamesWon", gamesWon },
                    { "currentStreak", 0 },
                    { "bestStreak", bestStreak }
                };
                SaveJsonObject(statsFilePath, updated);
            }
            catch
            {
                // Ignore persistence errors on shutdown
            }
        }

        private void SaveWindowState()
        {
            try
            {
                Directory.CreateDirectory(dataDir);
                bool maximized = WindowState == FormWindowState.Maximized;
                Rectangle bounds = maximized ? RestoreBounds : new Rectangle(Location, ClientSize);
                var data = new Dictionary<string, object>
                {
                    { "version", 5 },
                    { "width", maximized ? bounds.Width : ClientSize.Width },
                    { "height", maximized ? bounds.Height : ClientSize.Height },
                    { "maximized", maximized }
                };
                string json = serializer.Serialize(data);
                WriteFileAtomic(windowFilePath, json);
            }
            catch
            {
                // Ignore persistence errors on shutdown
            }
        }

        private string LoadValidatedJsonFile(string path)
        {
            try
            {
                if (!File.Exists(path)) return null;
                string raw = File.ReadAllText(path, Encoding.UTF8);
                var parsed = serializer.Deserialize<Dictionary<string, object>>(raw);
                if (parsed == null) return null;
                return raw;
            }
            catch
            {
                return null;
            }
        }

        private void SaveJsonObject(string path, object obj)
        {
            try
            {
                if (obj == null) return;
                Directory.CreateDirectory(dataDir);
                string json = serializer.Serialize(obj);
                WriteFileAtomic(path, json);
            }
            catch
            {
                // Ignore disk write errors
            }
        }

        private void SaveSessionJson(string sessionJson)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(sessionJson))
                {
                    if (File.Exists(sessionFilePath))
                    {
                        File.Delete(sessionFilePath);
                    }
                    return;
                }
                Directory.CreateDirectory(dataDir);
                WriteFileAtomic(sessionFilePath, sessionJson);
            }
            catch
            {
                // Ignore disk write errors
            }
        }

        private static void WriteFileAtomic(string targetPath, string content)
        {
            string tmpPath = targetPath + ".tmp";
            File.WriteAllText(tmpPath, content, new UTF8Encoding(false));
            if (File.Exists(targetPath))
            {
                File.Copy(tmpPath, targetPath, true);
                File.Delete(tmpPath);
            }
            else
            {
                File.Move(tmpPath, targetPath);
            }
        }

        private async System.Threading.Tasks.Task InitializeWebViewAsync()
        {
            try
            {
                string userDataFolder = Path.Combine(dataDir, "WebView2");
                Directory.CreateDirectory(userDataFolder);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
                await webView.EnsureCoreWebView2Async(env);

                CoreWebView2 core = webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;

                // Inject persisted settings, stats, and mid-game session before any page scripts run
                var initScript = new StringBuilder();
                string savedSettings = LoadValidatedJsonFile(settingsFilePath);
                if (!string.IsNullOrEmpty(savedSettings))
                {
                    initScript.Append("window.__solitaireSavedSettingsBase64 = '")
                              .Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(savedSettings)))
                              .Append("';\n");
                }
                string savedStats = LoadValidatedJsonFile(statsFilePath);
                if (!string.IsNullOrEmpty(savedStats))
                {
                    initScript.Append("window.__solitaireSavedStatsBase64 = '")
                              .Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(savedStats)))
                              .Append("';\n");
                }
                string savedSession = LoadValidatedJsonFile(sessionFilePath);
                if (!string.IsNullOrEmpty(savedSession))
                {
                    initScript.Append("window.__solitaireSavedSessionBase64 = '")
                              .Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(savedSession)))
                              .Append("';\n");
                }
                if (initScript.Length > 0)
                {
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(initScript.ToString());
                }

                core.WebMessageReceived += (s, e) =>
                {
                    try
                    {
                        string raw = e.TryGetWebMessageAsString();
                        if (string.IsNullOrEmpty(raw)) return;

                        if (string.Equals(raw, "exit", StringComparison.OrdinalIgnoreCase))
                        {
                            BeginInvoke((Action)Close);
                            return;
                        }

                        var msg = serializer.Deserialize<Dictionary<string, object>>(raw);
                        if (msg == null || !msg.ContainsKey("type")) return;
                        string type = Convert.ToString(msg["type"]);

                        if (string.Equals(type, "saveOptions", StringComparison.OrdinalIgnoreCase) && msg.ContainsKey("options"))
                        {
                            SaveJsonObject(settingsFilePath, msg["options"]);
                        }
                        else if (string.Equals(type, "saveStats", StringComparison.OrdinalIgnoreCase) && msg.ContainsKey("stats"))
                        {
                            SaveJsonObject(statsFilePath, msg["stats"]);
                        }
                        else if (string.Equals(type, "saveSession", StringComparison.OrdinalIgnoreCase) && msg.ContainsKey("sessionJson"))
                        {
                            SaveSessionJson(Convert.ToString(msg["sessionJson"]));
                        }
                        else if (string.Equals(type, "gameProgress", StringComparison.OrdinalIgnoreCase))
                        {
                            if (msg.ContainsKey("inProgress")) currentGameInProgress = Convert.ToBoolean(msg["inProgress"]);
                            if (msg.ContainsKey("saveGameOnExit")) currentSaveGameOnExit = Convert.ToBoolean(msg["saveGameOnExit"]);
                        }
                        else if (string.Equals(type, "exit", StringComparison.OrdinalIgnoreCase))
                        {
                            BeginInvoke((Action)Close);
                        }
                    }
                    catch
                    {
                        // Ignore malformed messages
                    }
                };

                core.WindowCloseRequested += (s, e) => BeginInvoke((Action)Close);

                string contentDir = EmbeddedBootstrap.ResolveWebContentDir();
                core.SetVirtualHostNameToFolderMapping(
                    "solitaire.local",
                    contentDir,
                    CoreWebView2HostResourceAccessKind.Allow
                );

                core.Navigate("https://solitaire.local/index.html");
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Failed to initialize Microsoft Edge WebView2 Runtime.\n\n" + ex.Message,
                    "Solitaire",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            try
            {
                NativeMethods.SetProcessDPIAware();
            }
            catch
            {
                // Ignore if unavailable
            }

            EmbeddedBootstrap.Register();
            RunApplication();
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void RunApplication()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SolitaireForm());
        }
    }
}
