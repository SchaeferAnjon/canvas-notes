/**
 * 导入的 VS Code 主题：换算好的变量存在软件设置目录 themes/<id>.json（不进库）。
 * .json 直接读（include 的文件到同一个文件夹里找）；.vsix 是 zip，读里面 extension/package.json 的 contributes.themes，一个扩展里的几套都导进来。
 */
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { readZip } from './zip'
import { convertTheme, joinPosix, loadThemeChain, parseJsonc, type ThemeFile } from '../shared/vscode-theme'
import { atomicWriteSync } from '@cn/atomic'

export { readZip }

/** 一个 .json 或 .vsix 换算成我们的主题（vsix 里可能有好几套） */
export function themesFromFile(path: string): ThemeFile[] {
  const source = basename(path)
  if (/\.vsix$/i.test(path)) {
    const zip = readZip(readFileSync(path))
    const text = (p: string) => {
      const b = zip.get(p)
      if (!b) throw new Error(`扩展里没有 ${p}`)
      return b.toString('utf8')
    }
    const pkg = parseJsonc(text('extension/package.json')) as { contributes?: { themes?: { label?: string; uiTheme?: string; path?: string }[] } }
    const list = pkg.contributes?.themes ?? []
    if (!list.length) throw new Error('这个扩展里没有颜色主题')
    return list.map((t) => {
      if (typeof t.path !== 'string') throw new Error('扩展里的主题没写文件路径')
      const entry = joinPosix('extension', t.path)
      return convertTheme(loadThemeChain(entry, text), { name: t.label, uiTheme: t.uiTheme, source })
    })
  }
  const dir = dirname(path)
  const chain = loadThemeChain(basename(path), (p) => readFileSync(join(dir, p), 'utf8'))
  return [convertTheme(chain, { source })]
}

export class ThemeStore {
  constructor(private dir: string) {}

  list(): ThemeFile[] {
    let names: string[]
    try {
      names = readdirSync(this.dir)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
    return names
      .filter((n) => /^vsc-[a-z0-9-]+\.json$/.test(n))
      .sort()
      .map((n) => JSON.parse(readFileSync(join(this.dir, n), 'utf8')) as ThemeFile)
  }

  /** 导入一个文件；同名的（id 一样）换成新的 */
  import(path: string): ThemeFile[] {
    const themes = themesFromFile(path)
    mkdirSync(this.dir, { recursive: true })
    for (const t of themes) {
      const f = join(this.dir, t.id + '.json')
      atomicWriteSync(f, JSON.stringify(t, null, 2))
    }
    return themes
  }

  remove(id: string) {
    if (!/^vsc-[a-z0-9-]+$/.test(id)) throw new Error('主题 id 不对')
    rmSync(join(this.dir, id + '.json'), { force: true })
  }
}
