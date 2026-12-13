// SPDX-License-Identifier: GPL-3.0-only
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hix', {
  win: {
    minimize: () => ipcRenderer.send('window', 'minimize'),
    maximize: () => ipcRenderer.send('window', 'maximize'),
    close: () => ipcRenderer.send('window', 'close'),
  },
  desktop: {
    options: () => ipcRenderer.invoke('desktop:options'),
    set: (patch) => ipcRenderer.invoke('desktop:set', patch),
  },
  /** text is being typed: the controller is not to be taken meanwhile */
  typing: (on) => ipcRenderer.send('typing', on),
  request: (method, path, body) => ipcRenderer.invoke('daemon:request', method, path, body),
  /** `listener(event)` for each button pressed while this is held, `listener(null)` when it ends by itself. */
  capture: (listener) => {
    const handle = (_event, value) => listener(value);
    ipcRenderer.on('daemon:capture', handle);
    ipcRenderer.send('capture:start');
    return () => {
      ipcRenderer.removeListener('daemon:capture', handle);
      ipcRenderer.send('capture:stop');
    };
  },
  /** `listener(state)` after every change of the daemon, `listener(null)` while it cannot be reached. */
  subscribe: (listener, logged) => {
    const handle = (_event, state) => listener(state);
    const line = (_event, value) => logged?.(value);
    ipcRenderer.on('daemon:state', handle);
    ipcRenderer.on('daemon:log', line);
    ipcRenderer.send('daemon:subscribe');
    return () => {
      ipcRenderer.removeListener('daemon:state', handle);
      ipcRenderer.removeListener('daemon:log', line);
    };
  },
});
