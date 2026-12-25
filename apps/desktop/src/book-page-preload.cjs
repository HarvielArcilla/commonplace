// All the hidden window that draws a book's pages may do (book-pages.js).
const { contextBridge, ipcRenderer } = require('electron')
if (window === window.top) {
  contextBridge.exposeInMainWorld('commonplaceWords', ipcRenderer.sendSync('words'))
  contextBridge.exposeInMainWorld('bookPage', {
    onDraw: (fn) => ipcRenderer.on('book-page:draw', (_e, ask) => fn(ask)),
    done: (answer) => ipcRenderer.send('book-page:done', answer),
    ready: () => ipcRenderer.send('book-page:ready')
  })
}
