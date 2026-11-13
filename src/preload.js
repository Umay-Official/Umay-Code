// The only bridge between the page and the app. The API key stays in the main process; the page can only
// save a new one, ask whether one exists, or delete it.
const { contextBridge, ipcRenderer } = require('electron');

const subscribe = channel => listener => {
  const handler = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('umay', {
  info: () => ipcRenderer.invoke('app:info'),
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    onState: subscribe('update:state'),
  },
  key: {
    status: () => ipcRenderer.invoke('key:status'),
    save: key => ipcRenderer.invoke('key:save', key),
    importCli: () => ipcRenderer.invoke('key:import-cli'),
    remove: () => ipcRenderer.invoke('key:delete'),
  },
  models: () => ipcRenderer.invoke('models:list'),
  modelNames: () => ipcRenderer.invoke('models:names'),
  processes: {
    list: () => ipcRenderer.invoke('process:list'),
    stop: (folder, id) => ipcRenderer.invoke('process:stop', { folder, id }),
    open: url => ipcRenderer.invoke('process:open', url),
    onUpdate: subscribe('process:update'),
  },
  folder: {
    pick: () => ipcRenderer.invoke('folder:pick'),
    undo: folder => ipcRenderer.invoke('folder:undo', folder),
  },
  chats: {
    list: () => ipcRenderer.invoke('chats:list'),
    save: chat => ipcRenderer.invoke('chats:save', chat),
    remove: id => ipcRenderer.invoke('chats:delete', id),
  },
  chat: {
    send: request => ipcRenderer.invoke('chat:send', request),
    stop: id => ipcRenderer.invoke('chat:stop', id),
    approve: (id, callId, verdict) => ipcRenderer.invoke('chat:approve', { id, callId, verdict }),
    onEvent: subscribe('chat:event'),
  },
});
