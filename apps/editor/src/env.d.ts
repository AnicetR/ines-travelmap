/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}
interface Window {
  /** Provided by the Electron preload script. */
  tms?: {
    apiBase: string
    token: string
    revealInFolder(path: string): Promise<void>
    pickFiles(opts: { filters?: { name: string; extensions: string[] }[] }): Promise<string[]>
  }
}
