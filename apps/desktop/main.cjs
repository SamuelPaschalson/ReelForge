const { app, BrowserWindow, ipcMain, dialog, shell, Notification, session, safeStorage } = require("electron");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const { fork, execSync } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");

// Load brand config or fallback
let brand = {
  name: "rindrow",
  productName: "RinDrow",
  version: "1.0.0",
  apiBaseUrl: "https://api.reelforge.xyz",
  tagline: "Turn one long video into a month of shorts",
};
try {
  // brand.json ships inside the app (copied by scripts/prepare.cjs); in dev it's in config/.
  const brandPath = [path.join(__dirname, "brand.json"), path.resolve(__dirname, "..", "..", "config", "brand.json")]
    .find((p) => fs.existsSync(p));
  if (brandPath) brand = { ...brand, ...JSON.parse(fs.readFileSync(brandPath, "utf-8")) };
} catch (e) {
  console.warn("Could not read brand.json, using default:", e.message);
}

let mainWindow = null;
let splash = null;
let apiProcess = null;
const LAUNCH_SECRET = crypto.randomBytes(32).toString("hex");
const SECRET_COOKIE = "rd_launch";
const WEB_BASE = (process.env.RINDROW_WEB_URL || "https://rindrow.com").replace(/\/$/, "");
const API_BASE = (process.env.RINDROW_API_URL || brand.apiBaseUrl || "https://api.reelforge.xyz").replace(/\/$/, "");
if (app.isPackaged && !API_BASE.startsWith("https://")) throw new Error("The packaged RinDrow app requires an HTTPS production API URL.");
const REFRESH_FILE = path.join(app.getPath("userData"), "desktop-session.bin");
let desktopAuth = { accessToken: null, refreshToken: null, user: null };
let pendingAuth = null;
let pendingAuthTimer = null;
let pendingDeepLink = null;
let lastApiError = "";
let refreshTimer = null;
const API_HOST = "127.0.0.1";
let API_PORT = 0; // a free port, picked at start (never clashes with a dev server on 3001)
const apiUrl = (p = "/") => `http://${API_HOST}:${API_PORT}${p}`;

function persistRefreshToken(token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure sign-in storage is unavailable on this Windows account.");
  const encrypted = safeStorage.encryptString(token);
  fs.mkdirSync(path.dirname(REFRESH_FILE), { recursive: true });
  fs.writeFileSync(REFRESH_FILE, encrypted);
}

async function localApi(pathname, body) {
  const response = await fetch(apiUrl(pathname), {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `${SECRET_COOKIE}=${LAUNCH_SECRET}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not update the local workspace session.");
  return data;
}

async function refreshHostedSession(refreshToken) {
  const response = await fetch(`${API_BASE}/api/desktop/refresh`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }), signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.accessToken || !data.refreshToken) throw new Error(data.error || "Your sign-in expired.");
  persistRefreshToken(data.refreshToken);
  return data;
}

function scheduleRefresh(expiresIn = 15 * 60) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    if (!desktopAuth.refreshToken) return;
    try {
      const data = await refreshHostedSession(desktopAuth.refreshToken);
      desktopAuth = { accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user };
      const local = await localApi("/api/desktop/session", { accessToken: data.accessToken });
      desktopAuth.user = local.user || data.user;
      mainWindow?.webContents.send("desktop:auth-changed");
      scheduleRefresh(data.expiresIn);
    } catch (e) {
      console.warn(`[desktop] Session refresh failed: ${e.message}`);
      desktopAuth = { accessToken: null, refreshToken: null, user: null };
      fs.rmSync(REFRESH_FILE, { force: true });
      await localApi("/api/desktop/logout", {}).catch(() => {});
      mainWindow?.webContents.send("desktop:auth-error", "Your sign-in expired. Please sign in again.");
      mainWindow?.webContents.send("desktop:auth-changed");
    }
  }, Math.max(60_000, (Number(expiresIn) - 60) * 1000));
  refreshTimer.unref?.();
}

async function restoreDesktopSession() {
  if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(REFRESH_FILE)) return;
  try {
    const token = safeStorage.decryptString(fs.readFileSync(REFRESH_FILE));
    const data = await refreshHostedSession(token);
    desktopAuth = { accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user };
    const local = await localApi("/api/desktop/session", { accessToken: data.accessToken });
    desktopAuth.user = local.user;
    scheduleRefresh(data.expiresIn);
  } catch (e) {
    desktopAuth = { accessToken: null, refreshToken: null, user: null };
    fs.rmSync(REFRESH_FILE, { force: true });
    console.warn(`[desktop] Stored account session needs sign-in: ${e.message}`);
  }
}

async function beginDesktopSignIn(mode = "login") {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure storage is unavailable. Update Windows and try again.");
  clearTimeout(pendingAuthTimer);
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(32).toString("base64url");
  pendingAuth = { verifier, challenge, state, createdAt: Date.now() };
  const next = `/desktop-authorize?challenge=${encodeURIComponent(challenge)}&state=${encodeURIComponent(state)}`;
  const target = `${WEB_BASE}/#/${mode === "signup" ? "signup" : "login"}?next=${encodeURIComponent(next)}`;
  try {
    await shell.openExternal(target);
  } catch (error) {
    pendingAuth = null;
    throw error;
  }
  pendingAuthTimer = setTimeout(() => {
    if (pendingAuth?.state !== state) return;
    pendingAuth = null;
    mainWindow?.webContents.send("desktop:auth-error", "Sign-in timed out. You can try again when you're ready.");
  }, 10 * 60_000);
  pendingAuthTimer.unref?.();
  return { opened: true };
}

function cancelDesktopSignIn() {
  clearTimeout(pendingAuthTimer);
  pendingAuthTimer = null;
  pendingAuth = null;
  mainWindow?.webContents.send("desktop:auth-canceled");
  return true;
}

async function completeDesktopSignIn(url) {
  if (!pendingAuth || Date.now() - pendingAuth.createdAt > 10 * 60_000) return;
  let callback;
  try { callback = new URL(url); } catch { return; }
  if (callback.protocol !== "rindrow:" || callback.hostname !== "auth" || callback.pathname !== "/callback") return;
  const code = callback.searchParams.get("code");
  const state = callback.searchParams.get("state");
  const saved = pendingAuth;
  pendingAuth = null;
  clearTimeout(pendingAuthTimer);
  pendingAuthTimer = null;
  if (!code || state !== saved.state) throw new Error("Sign-in state did not match. Start sign-in again.");
  const response = await fetch(`${API_BASE}/api/desktop/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, state, verifier: saved.verifier }), signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.accessToken || !data.refreshToken) throw new Error(data.error || "Could not finish sign-in.");
  persistRefreshToken(data.refreshToken);
  const local = await localApi("/api/desktop/session", { accessToken: data.accessToken });
  desktopAuth = { accessToken: data.accessToken, refreshToken: data.refreshToken, user: local.user || data.user };
  scheduleRefresh(data.expiresIn);
  mainWindow?.webContents.send("desktop:auth-changed");
}

function handleProtocolUrl(url) {
  if (!String(url).startsWith("rindrow://")) return;
  if (!API_PORT) { pendingDeepLink = url; return; }
  completeDesktopSignIn(url).catch((e) => {
    console.error(`[desktop] Sign-in could not complete: ${e.message}`);
    mainWindow?.webContents.send("desktop:auth-error", e.message);
  });
}

if (process.platform === "win32" && !app.isPackaged) {
  app.setAsDefaultProtocolClient("rindrow", process.execPath, [path.resolve(process.argv[1] || __dirname)]);
} else {
  app.setAsDefaultProtocolClient("rindrow");
}
app.on("open-url", (event, url) => { event.preventDefault(); handleProtocolUrl(url); });

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, API_HOST, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Enforce single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
app.on("second-instance", (_event, commandLine) => {
    const url = commandLine.find((arg) => String(arg).startsWith("rindrow://"));
    if (url) handleProtocolUrl(url);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function resolvePaths() {
  const isPackaged = app.isPackaged;
  const repoRoot = path.resolve(__dirname, "..", "..");
  
  const userData = app.getPath("userData");
  if (isPackaged) {
    const resPath = process.resourcesPath;
    return {
      isPackaged: true,
      apiServer: path.join(resPath, "api", "server.js"),
      dataDir: path.join(userData, "data"),
      modelsDir: path.join(userData, "models"),
      engineDir: path.join(resPath, "engine"),
      pythonBin: path.join(resPath, "python", "python.exe"),
      ffmpeg: path.join(resPath, "bin", "ffmpeg.exe"),
      ffprobe: path.join(resPath, "bin", "ffprobe.exe"),
      webDist: path.join(resPath, "web"),
      icon: path.join(__dirname, "assets", "icon.ico"),
    };
  }

  // Development paths
  const engineVenvPython = path.join(repoRoot, "engine", ".venv", "Scripts", "python.exe");
  const bin = (exe) => [process.env[`REELFORGE_${exe.toUpperCase()}`], path.join(repoRoot, "assets", "bin", `${exe}.exe`)]
    .find((p) => p && fs.existsSync(p)) || null;
  return {
    isPackaged: false,
    apiServer: path.join(repoRoot, "apps", "api", "server.js"),
    // Dev runs keep their own data so they never mix with the web dev server's.
    dataDir: path.join(userData, "data-dev"),
    modelsDir: null, // dev: the usual Hugging Face cache
    engineDir: path.join(repoRoot, "engine"),
    pythonBin: fs.existsSync(engineVenvPython) ? engineVenvPython : "python",
    ffmpeg: bin("ffmpeg"),
    ffprobe: bin("ffprobe"),
    webDist: path.join(repoRoot, "apps", "web", "dist"),
    icon: path.join(repoRoot, "apps", "web", "public", "brand", "favicon-192.png"),
  };
}

function startApiServer(paths) {
  console.log("[desktop] Starting RinDrow backend service...");

  const env = {
    ...process.env,
    DESKTOP_MODE: "1",
    PORT: String(API_PORT),
    HOST: API_HOST,
    REELFORGE_DATA_DIR: paths.dataDir,
    REELFORGE_ENGINE_DIR: paths.engineDir,
    REELFORGE_WEB_DIST: paths.webDist,
    PYTHON_BIN: paths.pythonBin,
    PYTHONNOUSERSITE: "1",          // never mix in the user's own Python packages
    PYTHONDONTWRITEBYTECODE: "1",   // the install folder may be read-only
    DESKTOP_SECRET: LAUNCH_SECRET,
    RINDROW_WEB_URL: WEB_BASE,
    RINDROW_API_URL: API_BASE,
  };
  // Speech models download here on first use (per user, outside the install folder).
  if (paths.modelsDir) env.HF_HOME = paths.modelsDir;

  if (paths.ffmpeg) env.REELFORGE_FFMPEG = paths.ffmpeg;
  if (paths.ffprobe) env.REELFORGE_FFPROBE = paths.ffprobe;

  // Fork the API Express server
  apiProcess = fork(paths.apiServer, [], {
    env,
    cwd: path.dirname(paths.apiServer),
    stdio: ["pipe", "pipe", "pipe", "ipc"],
  });

  apiProcess.stdout?.on("data", (d) => console.log(`[api] ${d.toString().trim()}`));
  apiProcess.stderr?.on("data", (d) => {
    const t = d.toString().trim();
    lastApiError = t.slice(-600);
    console.error(`[api:err] ${t}`);
  });

  apiProcess.on("exit", (code, sig) => {
    console.log(`[desktop] Backend process exited (code=${code}, sig=${sig})`);
    apiProcess = null;
  });
}

function waitForApi(timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (!apiProcess) return resolve(false); // it exited
      http.get(apiUrl("/api/health"), (res) => {
        if (res.statusCode === 200) {
          resolve(true);
        } else if (Date.now() - start < timeoutMs) {
          setTimeout(check, 300);
        } else {
          resolve(false);
        }
      }).on("error", () => {
        if (Date.now() - start < timeoutMs) {
          setTimeout(check, 300);
        } else {
          resolve(false);
        }
      });
    };
    check();
  });
}

function createWindow(paths) {
  mainWindow = new BrowserWindow({
    title: brand.productName,
    width: 1280,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: "#0B0720",
    show: false,
    icon: paths.icon,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  });

  // Remove default menu bar for a clean app feel
  mainWindow.setMenuBarVisibility(false);

  // Load backend-hosted web app
  mainWindow.loadURL(apiUrl("/"));

  mainWindow.once("ready-to-show", () => {
    setSplash("Ready", 100);
    setTimeout(() => {
      mainWindow?.show();
      if (splash && !splash.isDestroyed()) splash.close();
      splash = null;
    }, 300);
  });

  mainWindow.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(apiUrl("/"))) {
      e.preventDefault();
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.webContents.on("will-attach-webview", (e) => e.preventDefault());

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function setupIpc(paths) {
  ipcMain.handle("app:get-info", () => ({
    name: brand.productName,
    version: brand.version,
    isDesktop: true,
    isPackaged: app.isPackaged,
  }));
  ipcMain.handle("desktop:start-sign-in", (_e, mode) => beginDesktopSignIn(mode));
  ipcMain.handle("desktop:cancel-sign-in", () => cancelDesktopSignIn());
  ipcMain.handle("desktop:sign-out", async () => {
    clearTimeout(refreshTimer);
    if (desktopAuth.refreshToken) {
      await fetch(`${API_BASE}/api/desktop/revoke`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: desktopAuth.refreshToken }), signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }
    desktopAuth = { accessToken: null, refreshToken: null, user: null };
    fs.rmSync(REFRESH_FILE, { force: true });
    await localApi("/api/desktop/logout", {}).catch(() => {});
    mainWindow?.webContents.send("desktop:auth-changed");
    return true;
  });

  ipcMain.handle("dialog:select-video", async () => {
    if (!mainWindow) return { canceled: true };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: "Select Video File",
      buttonLabel: "Select Video",
      filters: [
        { name: "Video Files", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "ts"] },
        { name: "Audio Files", extensions: ["mp3", "wav", "m4a", "aac", "ogg", "flac"] },
        { name: "All Files", extensions: ["*"] },
      ],
      properties: ["openFile"],
    });

    if (res.canceled || !res.filePaths.length) {
      return { canceled: true };
    }

    const filePath = res.filePaths[0];
    const stat = fs.statSync(filePath);
    return {
      canceled: false,
      filePath,
      fileName: path.basename(filePath),
      fileSize: stat.size,
    };
  });

  ipcMain.handle("dialog:select-folder", async () => {
    if (!mainWindow) return { canceled: true };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: "Select Directory",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    return { canceled: false, folderPath: res.filePaths[0] };
  });

  const inData = (targetPath) => {
    if (!targetPath || typeof targetPath !== "string") return null;
    const full = path.resolve(targetPath);
    const root = path.resolve(paths.dataDir) + path.sep;
    return full.startsWith(root) && fs.existsSync(full) ? full : null;
  };
  const fromApp = (e) => mainWindow && e.sender === mainWindow.webContents;
  ipcMain.handle("shell:show-item-in-folder", (e, targetPath) => {
    const full = fromApp(e) && inData(targetPath);
    if (!full) return false;
    shell.showItemInFolder(full);
    return true;
  });

  ipcMain.handle("shell:open-path", async (e, targetPath) => {
    const full = fromApp(e) && inData(targetPath);
    if (!full || !/\.(mp4|srt|jpg|png)$/i.test(full)) return false;
    await shell.openPath(full);
    return true;
  });

  ipcMain.handle("shell:open-external", async (e, url) => {
    if (fromApp(e) && typeof url === "string" && /^https:\/\//i.test(url)) {
      await shell.openExternal(url);
      return true;
    }
    return false;
  });

  ipcMain.handle("app:notify", (_e, { title, body }) => {
    if (Notification.isSupported()) {
      new Notification({
        title: title || brand.productName,
        body: body || "",
        icon: paths.icon,
      }).show();
      return true;
    }
    return false;
  });
}

function cleanupProcesses() {
  if (apiProcess && apiProcess.pid) {
    try {
      if (process.platform === "win32") {
        execSync(`taskkill /pid ${apiProcess.pid} /T /F`, { stdio: "ignore" });
      } else {
        process.kill(-apiProcess.pid, "SIGTERM");
      }
    } catch {
      try { apiProcess.kill("SIGKILL"); } catch {}
    }
    apiProcess = null;
  }
}

function createSplash(paths) {
  splash = new BrowserWindow({
    width: 880, height: 520, frame: false, transparent: true, resizable: false,
    movable: true, show: false, icon: paths.icon, title: brand.productName,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
  });
  splash.loadFile(path.join(__dirname, "splash.html"), { query: { v: brand.version } });
  splash.once("ready-to-show", () => splash?.show());
  splash.on("closed", () => { splash = null; });
}

function setSplash(text, pct) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents.executeJavaScript(`window.setStatus(${JSON.stringify(text)}, ${Number(pct) || 0})`).catch(() => {});
}

function lockSession() {
  const allowed = new Set(["notifications", "clipboard-sanitized-write"]);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
}

app.whenReady().then(async () => {
  const paths = resolvePaths();
  fs.mkdirSync(paths.dataDir, { recursive: true });
  lockSession();
  createSplash(paths);
  setupIpc(paths);
  API_PORT = await freePort();
  setSplash("Starting the workspace…", 24);
  startApiServer(paths);

  const ready = await waitForApi();
  if (!ready) {
    if (splash && !splash.isDestroyed()) splash.close();
    dialog.showErrorBox(`${brand.productName} couldn't start`,
      `The ${brand.productName} engine didn't start. Try opening the app again; if it keeps happening, reinstall it.\n\n${lastApiError || ""}`.trim());
    cleanupProcesses();
    app.quit();
    return;
  }

  setSplash("Loading your workspace…", 70);
  await session.defaultSession.cookies.set({
    url: apiUrl("/"), name: SECRET_COOKIE, value: LAUNCH_SECRET,
    httpOnly: true, sameSite: "strict",
  });
  await restoreDesktopSession();
  createWindow(paths);
  if (pendingDeepLink) {
    const deepLink = pendingDeepLink;
    pendingDeepLink = null;
    handleProtocolUrl(deepLink);
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(paths);
    }
  });
});

app.on("before-quit", () => {
  clearTimeout(refreshTimer);
  cleanupProcesses();
});

app.on("window-all-closed", () => {
  cleanupProcesses();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
