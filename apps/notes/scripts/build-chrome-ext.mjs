#!/usr/bin/env node
// 官方「画布笔记」Chrome 扩展程序（task-katl3）：把 src/chrome-ext/ 打成一个能「加载已解压的扩展程序」的文件夹 resources/chrome-ext/，
// 随软件打包（electron-builder 的 extraResources），软件第一次要用时拷到 userData/Chrome 扩展程序（main/chrome-ext.ts）。
//   electron-vite build / dev 时自动跑（electron.vite.config.ts），resources/chrome-ext 不进 git
//   node apps/notes/scripts/build-chrome-ext.mjs                  单独重新生成
//   node apps/notes/scripts/build-chrome-ext.mjs --out <文件夹>   打到别处（交给用户的那一份）
// 抽正文、选中的一段、网页上的记号直接打包软件里那几个文件（preload/page-extract.ts、webview-md.ts、webview-marks.ts…），不另写一份；
// 网页脚本里的 electron 换成 src/chrome-ext/electron-shim.ts。版本号跟软件一样（apps/notes/package.json）。
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const NOTES = join(HERE, '..')
const SRC = join(NOTES, 'src/chrome-ext')
export const OUT = join(NOTES, 'resources/chrome-ext')
const require = createRequire(join(NOTES, 'package.json'))

const NOTICE = '// 由 apps/notes/scripts/build-chrome-ext.mjs 从 apps/notes/src/chrome-ext 生成，别手改。含 @mozilla/readability（Apache-2.0）、turndown（MIT）、React（MIT）。\n'

async function one(entry, name, o = {}) {
  const { build } = await import(pathToFileURL(require.resolve('vite')).href)
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root: NOTES,
    mode: 'production',
    define: { 'process.env.NODE_ENV': '"production"' },
    // turndown 用浏览器版（同右栏网页的预加载，electron.vite.config.ts）
    resolve: { alias: [{ find: /^turndown$/, replacement: 'turndown/lib/turndown.browser.es.js' }, ...Object.entries(o.alias ?? {}).map(([find, replacement]) => ({ find, replacement }))] },
    plugins: o.react ? [(await import(pathToFileURL(require.resolve('@vitejs/plugin-react')).href)).default()] : [],
    build: {
      write: false,
      minify: o.minify ?? false,
      target: 'chrome116',
      cssCodeSplit: false,
      lib: { entry: join(SRC, entry), name, formats: ['iife'], fileName: () => `${name}.js`, cssFileName: name },
    },
  })
  const files = {}
  for (const f of (Array.isArray(out) ? out[0] : out).output) files[f.fileName] = f.type === 'chunk' ? NOTICE + f.code : f.source
  return files
}

/** 打包，返回 { 相对路径: 内容 }（图标另拷） */
export async function bundle() {
  const version = JSON.parse(readFileSync(join(NOTES, 'package.json'), 'utf8')).version
  const manifest = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'))
  manifest.version = version.replace(/[^\d.]/g, '')
  const shim = join(SRC, 'electron-shim.ts')
  const [sw, content, popup] = await Promise.all([one('sw.ts', 'sw'), one('content.ts', 'content', { alias: { electron: shim } }), one('popup.tsx', 'popup', { react: true, minify: true })])
  const css = Object.entries(popup).find(([k]) => k.endsWith('.css'))?.[1] ?? ''
  return {
    'manifest.json': JSON.stringify(manifest, null, 2) + '\n',
    'sw.js': sw['sw.js'],
    'content.js': content['content.js'],
    'popup.js': popup['popup.js'],
    'popup.css': typeof css === 'string' ? css : Buffer.from(css).toString('utf8'),
    'popup.html': readFileSync(join(SRC, 'popup.html'), 'utf8'),
  }
}

export function write(files, dir) {
  mkdirSync(join(dir, 'icons'), { recursive: true })
  for (const [k, v] of Object.entries(files)) writeFileSync(join(dir, k), v)
  cpSync(join(SRC, 'icons'), join(dir, 'icons'), { recursive: true })
}


if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await bundle()
  const at = process.argv.indexOf('--out')
  const dir = at > 0 ? process.argv[at + 1] : OUT
  write(files, dir)
  console.log(`写好 ${dir}（${Object.keys(files).length} 个文件和图标）`)
}
