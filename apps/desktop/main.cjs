const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require("electron");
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
let apiProcess = null;
let lastApiError = "";
const API_HOST = "127.0.0.1";
let API_PORT = 0; // a free port, picked at start (never clashes with a dev server on 3001)
const apiUrl = (p = "/") => `http://${API_HOST}:${API_PORT}${p}`;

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
  app.on("second-instance", () => {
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
      sandbox: false,
    },
  });

  // Remove default menu bar for a clean app feel
  mainWindow.setMenuBarVisibility(false);

  // Load backend-hosted web app
  mainWindow.loadURL(apiUrl("/"));

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http:") || url.startsWith("https:")) {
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

  ipcMain.handle("shell:show-item-in-folder", (_e, targetPath) => {
    if (targetPath && typeof targetPath === "string") {
      shell.showItemInFolder(targetPath);
      return true;
    }
    return false;
  });

  ipcMain.handle("shell:open-path", async (_e, targetPath) => {
    if (targetPath && typeof targetPath === "string") {
      await shell.openPath(targetPath);
      return true;
    }
    return false;
  });

  ipcMain.handle("shell:open-external", async (_e, url) => {
    if (url && (url.startsWith("http:") || url.startsWith("https:"))) {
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

app.whenReady().then(async () => {
  const paths = resolvePaths();
  fs.mkdirSync(paths.dataDir, { recursive: true });
  setupIpc(paths);
  API_PORT = await freePort();
  startApiServer(paths);

  const ready = await waitForApi();
  if (!ready) {
    dialog.showErrorBox(`${brand.productName} couldn't start`,
      `The ${brand.productName} engine didn't start. Try opening the app again; if it keeps happening, reinstall it.\n\n${lastApiError || ""}`.trim());
    cleanupProcesses();
    app.quit();
    return;
  }

  createWindow(paths);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(paths);
    }
  });
});

app.on("before-quit", () => {
  cleanupProcesses();
});

app.on("window-all-closed", () => {
  cleanupProcesses();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
