// SPDX-License-Identifier: GPL-3.0-only
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hix', {
  request: (method, path, body) => ipcRenderer.invoke('daemon:request', method, path, body),
  /** `listener(state)` after every change of the daemon, `listener(null)` while it cannot be reached. */
  subscribe: (listener) => {
    const handle = (_event, state) => listener(state);
    ipcRenderer.on('daemon:state', handle);
    ipcRenderer.send('daemon:subscribe');
    return () => ipcRenderer.removeListener('daemon:state', handle);
  },
});
