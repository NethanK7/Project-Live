const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pl', {
  pickAudio: () => ipcRenderer.invoke('pick-audio'),
  openOutput: kind => ipcRenderer.send('open-output', kind),
});
