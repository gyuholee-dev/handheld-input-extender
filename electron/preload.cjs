// SPDX-License-Identifier: GPL-3.0-only
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hix', {
  request: (method, path, body) => ipcRenderer.invoke('daemon:request', method, path, body),
});
