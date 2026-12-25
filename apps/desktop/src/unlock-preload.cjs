// What the window that asks for the passphrase may do (lock.js).
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('commonplaceWords', ipcRenderer.sendSync('words'))
contextBridge.exposeInMainWorld('lock', { open: (passphrase) => ipcRenderer.invoke('lock:open', passphrase) })
