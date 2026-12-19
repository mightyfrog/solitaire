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
        private static readonly string RuntimeDir = Path.Combine(DataDir, "runtime");
        private static readonly string WwwDir = Path.Combine(DataDir, "www");
        private static string cachedExeStamp;

        internal static string GetDataDir()
        {
            return DataDir;
        }

        private static string GetExeStamp()
        {
            if (cachedExeStamp != null) return cachedExeStamp;
            try
            {
                var fi = new FileInfo(Assembly.GetExecutingAssembly().Location);
                cachedExeStamp = fi.Length.ToString() + "_" + fi.LastWriteTimeUtc.Ticks.ToString();
            }
            catch
            {
                cachedExeStamp = "1";
            }
            return cachedExeStamp;
        }

        private static bool IsStampCurrent(string stampPath, string[] requiredFiles)
        {
            try
            {
                if (!File.Exists(stampPath)) return false;
                if (!string.Equals(File.ReadAllText(stampPath, Encoding.UTF8).Trim(), GetExeStamp(), StringComparison.Ordinal))
                {
                    return false;
                }
                foreach (string f in requiredFiles)
                {
                    if (!File.Exists(f)) return false;
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static void WriteStamp(string stampPath)
        {
            try
            {
                File.WriteAllText(stampPath, GetExeStamp(), new UTF8Encoding(false));
            }
            catch
            {
                // Ignore stamp write failures
            }
        }

        internal static void Register()
        {
            EnsureRuntimeDllsExtracted();
            AppDomain.CurrentDomain.AssemblyResolve += ResolveEmbeddedAssembly;
        }

        private static void EnsureRuntimeDllsExtracted()
        {
            try
            {
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string appLoader = Path.Combine(appDir, "WebView2Loader.dll");
                if (File.Exists(appLoader))
                {
                    NativeMethods.LoadLibrary(appLoader);
                    return;
                }

                Directory.CreateDirectory(RuntimeDir);
                string corePath = Path.Combine(RuntimeDir, "Microsoft.Web.WebView2.Core.dll");
                string winFormsPath = Path.Combine(RuntimeDir, "Microsoft.Web.WebView2.WinForms.dll");
                string loaderPath = Path.Combine(RuntimeDir, "WebView2Loader.dll");
                string stampPath = Path.Combine(RuntimeDir, "runtime.stamp");

                if (!IsStampCurrent(stampPath, new[] { corePath, winFormsPath, loaderPath }))
                {
                    ExtractResource("Microsoft.Web.WebView2.Core.dll", corePath);
                    ExtractResource("Microsoft.Web.WebView2.WinForms.dll", winFormsPath);
                    ExtractResource("WebView2Loader.dll", loaderPath);
                    WriteStamp(stampPath);
                }

                if (File.Exists(loaderPath))
                {
                    NativeMethods.SetDllDirectory(RuntimeDir);
                    NativeMethods.LoadLibrary(loaderPath);
                }
            }
            catch
            {
                // Allow default probing if extraction fails
            }
        }

        private static Assembly ResolveEmbeddedAssembly(object sender, ResolveEventArgs args)
        {
            try
            {
                string shortName = new AssemblyName(args.Name).Name;
                string fileName = shortName + ".dll";

                // Prefer file-backed Assembly.LoadFrom to avoid per-launch AMSI byte[] scan stalls
                string cachedPath = Path.Combine(RuntimeDir, fileName);
                if (File.Exists(cachedPath))
                {
                    return Assembly.LoadFrom(cachedPath);
                }

                // Fallback to direct in-memory stream if file was unavailable
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(fileName))
                {
                    if (stream == null) return null;
                    byte[] bytes = ReadAllBytes(stream);
                    return Assembly.Load(bytes);
                }
            }
            catch
            {
                return null;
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

            // Standalone single-EXE mode: extract embedded web assets once per EXE build stamp
            Directory.CreateDirectory(WwwDir);
            string[] webResources = new[]
            {
                "index.html",
                "style.css",
                "cards-art.js",
                "solitaire.js",
                "solitaire.ico"
            };
            string[] targetPaths = new string[webResources.Length];
            for (int i = 0; i < webResources.Length; i++)
            {
                targetPaths[i] = Path.Combine(WwwDir, webResources[i]);
            }

            string stampPath = Path.Combine(WwwDir, "www.stamp");
            if (!IsStampCurrent(stampPath, targetPaths))
            {
                for (int i = 0; i < webResources.Length; i++)
                {
                    ExtractResource(webResources[i], targetPaths[i]);
                }
                WriteStamp(stampPath);
            }
            return WwwDir;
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

        private static byte[] ReadAllBytes(Stream stream)
        {
            byte[] buffer = new byte[stream.Length];
            int offset = 0;
            while (offset < buffer.Length)
            {
                int read = stream.Read(buffer, offset, buffer.Length - offset);
                if (read <= 0) break;
                offset += read;
            }
            return buffer;
        }

        private static void ExtractResource(string resourceName, string targetPath)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
            {
                if (stream == null) return;
                byte[] desired = ReadAllBytes(stream);
                Directory.CreateDirectory(Path.GetDirectoryName(targetPath));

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
                        // File may be locked by another running instance; keep existing file
                        try { File.Delete(tmpPath); } catch { }
                    }
                }
                else
                {
                    File.Move(tmpPath, targetPath);
                }
            }
        }
    }

    internal sealed class SolitaireForm : Form
    {
        private readonly WebView2 webView;
        private readonly Panel coverPanel;
        private readonly string dataDir;
        private readonly string settingsFilePath;
        private readonly string sessionFilePath;
        private readonly string statsFilePath;
        private readonly string windowFilePath;
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
        private readonly System.Threading.Tasks.Task<CoreWebView2Environment> envTask;
        private readonly string earlyContentDir;
        private bool currentGameInProgress = false;
        private bool currentSaveGameOnExit = true;
        private bool coverDismissed = false;

        public SolitaireForm()
        {
            dataDir = EmbeddedBootstrap.GetDataDir();
            settingsFilePath = Path.Combine(dataDir, "settings.json");
            sessionFilePath = Path.Combine(dataDir, "session.json");
            statsFilePath = Path.Combine(dataDir, "stats.json");
            windowFilePath = Path.Combine(dataDir, "window.json");

            // Start WebView2 environment creation early (in parallel with Form layout/show)
            try
            {
                string userDataFolder = Path.Combine(dataDir, "WebView2");
                Directory.CreateDirectory(userDataFolder);
                earlyContentDir = EmbeddedBootstrap.ResolveWebContentDir();
                var envOptions = new CoreWebView2EnvironmentOptions("--no-proxy-server");
                envTask = CoreWebView2Environment.CreateAsync(null, userDataFolder, envOptions);
            }
            catch
            {
                // Will retry with full error handling inside InitializeWebViewAsync
            }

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

            // Green felt splash cover prevents WebView2's uninitialized black surface during cold start
            coverPanel = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(0, 128, 0)
            };
            Controls.Add(coverPanel);
            coverPanel.BringToFront();

            Load += async (sender, args) => await InitializeWebViewAsync();
            FormClosing += (sender, args) =>
            {
                RecordAbandonedLossOnCloseIfNeeded();
                SaveWindowState();
            };
        }

        private void DismissCover()
        {
            if (coverDismissed) return;
            coverDismissed = true;
            try
            {
                if (coverPanel != null && !coverPanel.IsDisposed)
                {
                    coverPanel.Visible = false;
                    Controls.Remove(coverPanel);
                    coverPanel.Dispose();
                }
            }
            catch
            {
                // Ignore UI cleanup errors
            }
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
                string contentDir = earlyContentDir ?? EmbeddedBootstrap.ResolveWebContentDir();
                CoreWebView2Environment env;
                if (envTask != null)
                {
                    env = await envTask;
                }
                else
                {
                    string userDataFolder = Path.Combine(dataDir, "WebView2");
                    Directory.CreateDirectory(userDataFolder);
                    var envOptions = new CoreWebView2EnvironmentOptions("--no-proxy-server");
                    env = await CoreWebView2Environment.CreateAsync(null, userDataFolder, envOptions);
                }

                // Read persisted state while WebView2 core initializes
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

                await webView.EnsureCoreWebView2Async(env);

                CoreWebView2 core = webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;

                if (initScript.Length > 0)
                {
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(initScript.ToString());
                }

                core.NavigationCompleted += (s, e) => BeginInvoke((Action)DismissCover);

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

                        if (string.Equals(type, "ready", StringComparison.OrdinalIgnoreCase))
                        {
                            BeginInvoke((Action)DismissCover);
                        }
                        else if (string.Equals(type, "saveOptions", StringComparison.OrdinalIgnoreCase) && msg.ContainsKey("options"))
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

                // Use .example (RFC 2606) rather than .local to avoid ~2s Windows mDNS lookup stalls
                core.SetVirtualHostNameToFolderMapping(
                    "solitaire.example",
                    contentDir,
                    CoreWebView2HostResourceAccessKind.Allow
                );

                core.Navigate("https://solitaire.example/index.html");
            }
            catch (Exception ex)
            {
                DismissCover();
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
