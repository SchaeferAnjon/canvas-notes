/**
 * B 线加的公开接口里的纯函数（task-ubzwo）：服务表、最右一列那一格、地址栏星标、翻译出错种类；
 * 和一条守门：右栏网页的预加载（沙箱里）只能是一个文件，引了 @cn/plugin-api 整个入口就会和 ext-api 拆出共用的块、网页里预加载整个起不来。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { railOf, ServiceRegistry, starOf, trErrorOf } from '@cn/plugin-api'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 导出脚本是 .mjs，没有类型
import { importsOf } from '../../../scripts/public-export.mjs'
import bookmarks from '../plugins/bookmarks/manifest.json'
import translate from '../plugins/translate/manifest.json'
import weread from '../plugins/weread/manifest.json'
import { readManifest } from '@cn/plugin-api/manifest'

const builtinSpec = (m: unknown) => {
  const r = readManifest(m, { builtin: true })
  if (!r.ok) throw new Error(r.errors.join('；'))
  return r.spec
}

describe('提供一项服务', () => {
  it('登记、取、撤掉；同名后登记的盖掉前面的，撤掉旧的那份不碰新的', () => {
    const r = new ServiceRegistry<{ demo: { n: number } }>()
    let changed = 0
    r.onChanged(() => changed++)
    expect(r.get('demo')).toBeNull()
    const a = { n: 1 }
    const offA = r.provide('demo', a)
    expect(r.get('demo')).toBe(a)
    const b = { n: 2 }
    r.provide('demo', b)
    offA()
    expect(r.get('demo')).toBe(b)
    expect(changed).toBe(2)
  })
})

describe('清单里的两处出现位置', () => {
  it('微信读书有最右一列一格，书签管家有地址栏星标，翻译两样都没有', () => {
    expect(railOf(weread)).toEqual([{ id: 'shelf', title: '微信读书', icon: 'book', url: 'https://weread.qq.com/web/shelf' }])
    expect(starOf(bookmarks)).toBe(true)
    expect(railOf(translate)).toEqual([])
    expect(starOf(translate)).toBe(false)
  })
  it('写错的那一格跳过：不是 https、缺字段', () => {
    const m = (rail: unknown) => ({ canvas_notes: { contributes: { rail } } })
    expect(railOf(m([{ id: 'a', title: 'A', icon: 'book', url: 'http://x.example/' }]))).toEqual([])
    expect(railOf(m([{ id: 'a', title: 'A', url: 'https://x.example/' }]))).toEqual([])
    expect(railOf(m('x'))).toEqual([])
    expect(starOf({ canvas_notes: { contributes: { star: true } } })).toBe(false)
  })
})

describe('照规范改的三个插件的清单', () => {
  it('读得过；作用在哪、在软件里运行、只给自带插件的权力和设计页的表一样', () => {
    const w = builtinSpec(weread)
    const b = builtinSpec(bookmarks)
    const t = builtinSpec(translate)
    expect([w.actsOn, b.actsOn, t.actsOn]).toEqual(['web', 'web', 'both'])
    expect([w.run, b.run, t.run]).toEqual(['in-app', 'in-app', 'in-app'])
    expect([w.privileges, b.privileges, t.privileges]).toEqual([['web.intercept'], [], ['ai.cli']])
    expect(b.permissions).toEqual(['notes.write'])
  })
})

describe('翻译出错的种类', () => {
  it('被安全检查拦下算 other，装坏了算没装，原话去掉两头空白、空的写「没翻成」', () => {
    expect(trErrorOf('blocked', ' x ', 'claude')).toEqual({ code: 'other', engine: 'claude', raw: 'x' })
    expect(trErrorOf('broken', '坏了')).toEqual({ code: 'not-installed', raw: '坏了' })
    expect(trErrorOf('timeout', '  ').raw).toBe('没翻成')
  })
})

describe('右栏网页的预加载只能是一个文件', () => {
  const SRC = join(__dirname, '..')
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []
    })
  it('预加载和插件网页那一半不引 @cn/plugin-api 整个入口（只引 /page、/services、/translate、/format、/api、/methods 这些）', () => {
    const bad = [...files(join(SRC, 'src/preload')), ...readdirSync(join(SRC, 'plugins')).flatMap((p) => (statSync(join(SRC, 'plugins', p, 'page'), { throwIfNoEntry: false }) ? files(join(SRC, 'plugins', p, 'page')) : []))]
      .filter((f) => (importsOf(readFileSync(f, 'utf8')) as string[]).includes('@cn/plugin-api'))
      .map((f) => relative(SRC, f))
    expect(bad).toEqual([])
  })
})

describe('给 AI 加工具', () => {
  it('名字要用插件编号开头、不重名；插件停用时 AI 看不到，撤掉以后没了', async () => {
    const { addAiTool, pluginTool, pluginTools, setToolGate } = await import('../src/main/plugins/ai-tools')
    const tool = { name: 'weread_test_books', description: '测试', inputSchema: { type: 'object' }, label: () => '看', run: async () => '两本' }
    expect(() => addAiTool('weread', { ...tool, name: 'books' })).toThrow(/插件编号开头/)
    const off = addAiTool('weread', tool)
    expect(() => addAiTool('weread', tool)).toThrow(/已经有了/)
    expect(pluginTools().map((t) => t.name)).toContain('weread_test_books')
    expect(await pluginTool('weread_test_books')!.run({})).toBe('两本')
    setToolGate((id) => id !== 'weread')
    expect(pluginTool('weread_test_books')).toBeNull()
    setToolGate(() => true)
    off()
    expect(pluginTool('weread_test_books')).toBeNull()
  })
})
