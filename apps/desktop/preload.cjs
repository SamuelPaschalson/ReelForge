const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("desktopApi", {
  isDesktop: true,
  // The real path of a file the user picked or dropped (read in place, no copy).
  getPathForFile: (file) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  getAppInfo: () => ipcRenderer.invoke("app:get-info"),
  selectVideoFile: () => ipcRenderer.invoke("dialog:select-video"),
  selectFolder: () => ipcRenderer.invoke("dialog:select-folder"),
  showItemInFolder: (fullPath) => ipcRenderer.invoke("shell:show-item-in-folder", fullPath),
  openPath: (fullPath) => ipcRenderer.invoke("shell:open-path", fullPath),
  openExternal: (url) => ipcRenderer.invoke("shell:open-external", url),
  notify: (title, body) => ipcRenderer.invoke("app:notify", { title, body }),
});
