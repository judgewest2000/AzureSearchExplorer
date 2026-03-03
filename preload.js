const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("azSearch", {
  listIndexes: (params) => ipcRenderer.invoke("azure:listIndexes", params),
  getIndexSchema: (params) => ipcRenderer.invoke("azure:getIndexSchema", params),
  search: (params) => ipcRenderer.invoke("azure:search", params),
});

contextBridge.exposeInMainWorld("ai", {
  suggest: (params) => ipcRenderer.invoke("ai:suggest", params),
});
