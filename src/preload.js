// The only bridge between the page and the app: version info and the update controls.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('umay', {
  info: () => ipcRenderer.invoke('app:info'),
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    onState: listener => {
      const handler = (_event, state) => listener(state);
      ipcRenderer.on('update:state', handler);
      return () => ipcRenderer.removeListener('update:state', handler);
    },
  },
});
