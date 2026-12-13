/** Vite 的 import.meta.glob（详情页的截图按文件名取网址），只写这里用到的那一种 */
interface ImportMeta {
  glob<T>(pattern: string, opts: { eager: true; query: string; import: string }): Record<string, T>
}
