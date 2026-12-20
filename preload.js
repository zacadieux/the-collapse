const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  quit: () => ipcRenderer.send('quit'), platform: 'linux',
  // online play: the main process hosts the relay and holds the socket (see main.js)
  net: {
    host: port => ipcRenderer.invoke('net-host', port),
    stop: () => ipcRenderer.invoke('net-stop'),
    connect: url => ipcRenderer.invoke('net-connect', url),
    send: text => ipcRenderer.send('net-send', text),
    close: () => ipcRenderer.invoke('net-close'),
    onMessage: fn => { ipcRenderer.removeAllListeners('net-msg'); ipcRenderer.on('net-msg', (e, t) => fn(t)); },
    onStatus: fn => { ipcRenderer.removeAllListeners('net-status'); ipcRenderer.on('net-status', (e, s) => fn(s)); },
  },
});
