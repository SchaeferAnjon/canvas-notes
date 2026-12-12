import type { CnChromeExtApi } from '../shared/chrome-ext'

declare global {
  interface Window {
    /** 设置 › Chrome 扩展程序，和主进程交来的剪藏（main/chrome-ext.ts） */
    cnChromeExt: CnChromeExtApi & {
      onCall(f: (id: number, op: string, arg: unknown) => void): () => void
      reply(id: number, ok: boolean, value: unknown): void
    }
  }
}
