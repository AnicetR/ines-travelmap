import { contextBridge, ipcRenderer } from 'electron'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''

contextBridge.exposeInMainWorld('tms', {
  apiBase: arg('tms-api'),
  token: arg('tms-token'),
  revealInFolder: (p: string) => ipcRenderer.invoke('tms:reveal', p),
  pickFiles: (opts: unknown) => ipcRenderer.invoke('tms:pick', opts)
})
