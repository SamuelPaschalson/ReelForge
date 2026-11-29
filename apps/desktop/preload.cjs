const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("desktopApi", {
  isDesktop: true,
  // The real path of a file the user picked or dropped (read in place, no copy).
  getPathForFile: (file) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  getAppInfo: () => ipcRenderer.invoke("app:get-info"),
  startSignIn: (mode) => ipcRenderer.invoke("desktop:start-sign-in", mode === "signup" ? "signup" : "login"),
  cancelSignIn: () => ipcRenderer.invoke("desktop:cancel-sign-in"),
  signOut: () => ipcRenderer.invoke("desktop:sign-out"),
  onAuthChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:auth-changed", listener);
    return () => ipcRenderer.removeListener("desktop:auth-changed", listener);
  },
  onAuthError: (callback) => {
    const listener = (_event, message) => callback(String(message || "Sign-in could not be completed."));
    ipcRenderer.on("desktop:auth-error", listener);
    return () => ipcRenderer.removeListener("desktop:auth-error", listener);
  },
  onAuthCanceled: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:auth-canceled", listener);
    return () => ipcRenderer.removeListener("desktop:auth-canceled", listener);
  },
  selectVideoFile: () => ipcRenderer.invoke("dialog:select-video"),
  selectFolder: () => ipcRenderer.invoke("dialog:select-folder"),
  showItemInFolder: (fullPath) => ipcRenderer.invoke("shell:show-item-in-folder", fullPath),
  openPath: (fullPath) => ipcRenderer.invoke("shell:open-path", fullPath),
  openExternal: (url) => ipcRenderer.invoke("shell:open-external", url),
  notify: (title, body) => ipcRenderer.invoke("app:notify", { title, body }),
});
