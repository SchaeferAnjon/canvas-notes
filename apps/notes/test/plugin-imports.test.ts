/**
 * 照插件规范写的自带插件（apps/notes/plugins/<编号>/）只引公开接口包（task-ubzwo，用户定「8 个插件按规范改、不再直接引软件内部代码」）：
 * - 自己文件夹里的相对路径；
 * - @cn/plugin-api（和它的 /main、/app、/ui、/manifest）；
 * - react；在主进程那一半（main/）里另外能引 electron、node: 开头的 Node 自带模块、插件自己用的第三方包（拦广告的 Ghostery 引擎）。
 * 别的 @cn/ 共用包、软件的 src/ 一律不行：要用就在公开接口里开一个口子。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { readManifest } from '@cn/plugin-api/manifest'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'plugins')
/** 插件主进程那一半能用的第三方包（照插件文件夹记） */
const THIRD_PARTY: Record<string, string[]> = { adblock: ['@ghostery/adblocker-electron'] }

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
  })
}

/** 一个文件里引了哪些（import … from、export … from、import()、require()） */
export function importsOf(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push((m[1] ?? m[2] ?? m[3] ?? m[4])!)
  return out
}

export function badImport(plugin: string, file: string, spec: string): string | null {
  const inMain = relative(join(ROOT, plugin), file).split(sep)[0] === 'main'
  if (spec.startsWith('.')) {
    const to = resolve(file, '..', spec)
    return to.startsWith(join(ROOT, plugin) + sep) || to === join(ROOT, plugin) ? null : '相对路径出了插件文件夹'
  }
  if (spec === '@cn/plugin-api' || spec.startsWith('@cn/plugin-api/')) return null
  if (spec === 'react' || spec.startsWith('react/')) return null
  if (inMain && (spec === 'electron' || spec.startsWith('node:'))) return null
  if (inMain && (THIRD_PARTY[plugin] ?? []).some((p) => spec === p || spec.startsWith(p + '/'))) return null
  return spec.startsWith('@cn/') ? '别的共用包要经公开接口用' : '不在能引的名单里'
}

describe('照规范写的插件只引公开接口', () => {
  const plugins = readdirSync(ROOT).filter((f) => statSync(join(ROOT, f)).isDirectory())
  it('七个自带插件都照规范写了（拦广告、剪藏、视频、课程笔记、翻译、微信读书、书签管家）', () => {
    expect(plugins).toEqual(expect.arrayContaining(['adblock', 'clip', 'video', 'course-notes', 'translate', 'weread', 'bookmarks']))
  })
  for (const p of plugins)
    it(`${p}：清单读得过，写明作用在哪和两组能力，不再在老插件的「作用在哪」表里`, () => {
      const raw = JSON.parse(readFileSync(join(ROOT, p, 'manifest.json'), 'utf8')) as { host_permissions?: unknown; canvas_notes?: { acts_on?: unknown } }
      const r = readManifest(raw, { builtin: true })
      expect(r.ok && r.errors).toBeFalsy()
      expect(raw.canvas_notes?.acts_on).toMatch(/^(web|app|both)$/)
      expect(Array.isArray(raw.host_permissions)).toBe(true)
      const legacy = /const LEGACY_ACTS_ON[^=]*=\s*(\{[^}]*\})/.exec(readFileSync(join(__dirname, '..', 'src', 'main', 'plugins', 'spec', 'index.ts'), 'utf8'))![1]!
      expect(legacy).not.toMatch(new RegExp(`['"]?${p}['"]?\\s*:`))
    })
  for (const p of plugins)
    it(`${p}：每个文件引的都在名单里`, () => {
      const bad: string[] = []
      for (const f of files(join(ROOT, p))) for (const s of importsOf(readFileSync(f, 'utf8'))) {
        const why = badImport(p, f, s)
        if (why) bad.push(`${relative(ROOT, f)}: ${s}（${why}）`)
      }
      expect(bad).toEqual([])
    })
  it('守门自己认得出坏的', () => {
    const f = join(ROOT, 'adblock', 'app', 'index.tsx')
    expect(badImport('adblock', f, '../../../src/renderer/plugins/host')).toBe('相对路径出了插件文件夹')
    expect(badImport('adblock', f, '@cn/design')).toBe('别的共用包要经公开接口用')
    expect(badImport('adblock', f, 'electron')).toBe('不在能引的名单里')
    expect(badImport('adblock', join(ROOT, 'adblock', 'main', 'index.ts'), 'electron')).toBeNull()
    expect(importsOf("import a from 'x'\nimport type { B } from \"y\"\nexport { c } from './z'\nimport './s.css'\nconst m = await import('w')")).toEqual(['x', 'y', './z', './s.css', 'w'])
  })
})
