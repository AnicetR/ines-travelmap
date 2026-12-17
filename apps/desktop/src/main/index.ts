import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer } from '@tms/server'

// A stable data folder, so the MCP server can find connection.json (see apps/mcp).
app.setPath('userData', join(app.getPath('appData'), 'Trip Map Studio'))

const here = dirname(fileURLToPath(import.meta.url))
const token = randomBytes(24).toString('hex')

/** API keys are encrypted with the OS keychain via Electron safeStorage. */
const secrets = {
  encrypt: (s: string) =>
    safeStorage.isEncryptionAvailable() ? 'ss:' + safeStorage.encryptString(s).toString('base64') : 'plain:' + Buffer.from(s).toString('base64'),
  decrypt: (s: string) =>
    s.startsWith('ss:') ? safeStorage.decryptString(Buffer.from(s.slice(3), 'base64'))
      : s.startsWith('plain:') ? Buffer.from(s.slice(6), 'base64').toString('utf8') : s
}

/** In a packaged app the viewer/editor builds live in resources; in the repo they live next to the sources. */
function assetDir(name: 'viewer' | 'editor'): string {
  const packaged = join(process.resourcesPath ?? '', name)
  if (app.isPackaged && existsSync(packaged)) return packaged
  return resolve(here, `../../../${name}/dist`)
}

/** The seed (first-run trips and settings) is bundled next to the builds; in the repo it sits in apps/server/seed. */
function seedDir(): string {
  const packaged = join(process.resourcesPath ?? '', 'seed')
  if (app.isPackaged && existsSync(packaged)) return packaged
  return resolve(here, '../../../server/seed')
}

/** Electron's own better-sqlite3 build (see scripts/prepare-native.mjs); node_modules keeps the Node build for tests. */
function sqliteBinding(): string {
  const packaged = join(process.resourcesPath ?? '', 'native/better_sqlite3.node')
  const file = app.isPackaged && existsSync(packaged) ? packaged : resolve(here, '../../native/better_sqlite3.node')
  if (!existsSync(file)) throw new Error('The Electron build of better-sqlite3 is missing. Run: pnpm --filter @tms/desktop prepare:native')
  return file
}

/** Dev runs (no packaged icon yet) use the PNG in build/. Packaged builds get theirs from electron-builder (icon.icns / icon.ico). */
const devIcon = resolve(here, '../../build/icon.png')

let port = 0
async function createWindow() {
  const editorUrl = process.env.TMS_EDITOR_URL
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 640,
    ...(!app.isPackaged && existsSync(devIcon) ? { icon: devIcon } : {}),
    title: 'Trip Map Studio', backgroundColor: '#faf9f5',
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: [`--tms-api=http://127.0.0.1:${port}`, `--tms-token=${token}`]
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  await win.loadURL(editorUrl ?? `http://127.0.0.1:${port}/`)
}

process.on('unhandledRejection', (e) => {
  dialog.showErrorBox('Trip Map Studio could not start', e instanceof Error ? e.message : String(e))
  app.exit(1)
})

app.whenReady().then(async () => {
  const dataDir = join(app.getPath('userData'), 'data')
  const srv = await startServer({
    dataDir, token, port: 0, secrets,
    viewerDist: assetDir('viewer'), editorDist: assetDir('editor'), seedDir: seedDir(), sqliteBinding: sqliteBinding(),
    corsOrigins: process.env.TMS_EDITOR_URL ? [process.env.TMS_EDITOR_URL] : []
  })
  port = srv.port

  ipcMain.handle('tms:reveal', (_e, p: string) => { if (typeof p === 'string' && p.startsWith(dataDir)) shell.showItemInFolder(p) })
  ipcMain.handle('tms:pick', async (_e, opts: { filters?: Electron.FileFilter[] }) => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: opts?.filters })
    return r.canceled ? [] : r.filePaths
  })

  if (process.platform === 'darwin' && !app.isPackaged && existsSync(devIcon)) app.dock?.setIcon(devIcon)
  await createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  app.on('before-quit', () => srv.close())
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
