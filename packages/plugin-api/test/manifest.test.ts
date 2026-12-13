/**
 * 插件清单（manifest.json 的 canvas_notes）读、查、默认位置、装插件时那一张的几行（task-ubzwo）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canvasLines, compareVersions, declares, defaultPlacement, readManifest } from '../src/manifest'
import { METHODS } from '../src/methods'
import { GROUPS } from '../src/api'
import { makeApi } from '../src/make'

const base = (cn?: unknown, extra: Record<string, unknown> = {}) => ({ manifest_version: 3, name: '网页高亮', version: '0.3.1', ...extra, ...(cn === undefined ? {} : { canvas_notes: cn }) })
const ok = (raw: unknown, opts?: Parameters<typeof readManifest>[1]) => {
  const r = readManifest(raw, opts)
  if (!r.ok) throw new Error(r.errors.join('；'))
  return r
}
const errs = (raw: unknown, opts?: Parameters<typeof readManifest>[1]) => {
  const r = readManifest(raw, opts)
  if (r.ok) throw new Error('应该读不过')
  return r.errors
}

describe('readManifest', () => {
  it('设计页那个例子：两组能力、改写删除用时询问、顶栏一颗', () => {
    const r = ok(
      base(
        { min_app_version: '0.5.0', permissions: ['notes.read', 'notes.write', 'ai'], optional_permissions: ['notes.edit'], contributes: { toolbar: [{ id: 'today', title: '今天的高亮', popup: 'today.html' }] } },
        { action: { default_popup: 'popup.html' }, host_permissions: ['<all_urls>'] },
      ),
      { appVersion: '0.5.21' },
    )
    expect(r.spec.permissions).toEqual(['notes.read', 'notes.write', 'ai'])
    expect(r.spec.optionalPermissions).toEqual(['notes.edit'])
    expect(r.spec.actsOn).toBe('both')
    expect(r.spec.run).toBe('isolated')
    expect(defaultPlacement(r.spec)).toEqual({ webBar: true, toolbar: true })
    expect(canvasLines(r.spec)).toEqual([
      { label: '读你库里所有笔记', atUse: false },
      { label: '新建笔记、往笔记末尾添加', atUse: false },
      { label: '用你的 AI 额度', atUse: false },
      { label: '改写、删除笔记', atUse: true },
    ])
    expect(declares(r.spec, 'notes.edit')).toBe('use')
    expect(declares(r.spec, 'notes.active')).toBeNull()
  })

  it('只动网页的普通 Chrome 插件一个字不改就能读：作用在网页、单独运行、不动画布笔记', () => {
    const r = ok({ manifest_version: 3, name: 'AdBlock', version: '6.0', action: {}, host_permissions: ['<all_urls>'] })
    expect(r.spec.actsOn).toBe('web')
    expect(r.spec.run).toBe('isolated')
    expect(canvasLines(r.spec)).toBeNull()
    expect(defaultPlacement(r.spec)).toEqual({ webBar: true, toolbar: false })
  })

  it('acts_on 写了照写的；没写按有没有网页栏按钮、顶栏图标定', () => {
    expect(ok(base({ acts_on: 'web' }, { action: {} })).spec.actsOn).toBe('web')
    expect(ok(base({ acts_on: 'both', contributes: { toolbar: [{ id: 'a', title: 'A', popup: 'a.html' }] } }, { action: {} })).spec.actsOn).toBe('both')
    expect(ok(base({ contributes: { toolbar: [{ id: 'a', title: 'A', popup: 'a.html' }] } })).spec.actsOn).toBe('app')
    expect(errs(base({ acts_on: 'notes' }))).toContain('acts_on 只能是 "web"、"app"、"both"')
  })

  it('notes.edit 写进 permissions、不认识的能力、版本太低、别人的插件要 privileged：都装不上，说清哪里不对', () => {
    expect(errs(base({ permissions: ['notes.edit'] }))[0]).toMatch(/optional_permissions/)
    expect(errs(base({ permissions: ['notes.everything'] }))[0]).toMatch(/不认识的能力/)
    expect(errs(base({ min_app_version: '0.9.0' }), { appVersion: '0.5.21' })[0]).toMatch(/要画布笔记 0\.9\.0 以上/)
    expect(errs(base({ run: 'in-app', privileged: ['net.block'] }))[0]).toMatch(/只给画布笔记自带的插件/)
    expect(errs(base({ privileged: ['net.block'] }), { builtin: true })).toContain('要 privileged 的插件得在画布笔记里运行（run: "in-app"）')
    expect(errs({ manifest_version: 2, name: 'x', version: '1' })).toContain('manifest_version 要写 3')
  })

  it('顶栏图标要有小窗或命令，命令要在 contributes.commands 里；路径不能出插件文件夹', () => {
    expect(errs(base({ contributes: { toolbar: [{ id: 'a', title: 'A' }] } }))).toContain('顶栏图标 a 要有 popup 或 command')
    expect(errs(base({ contributes: { toolbar: [{ id: 'a', title: 'A', command: 'go' }] } }))[0]).toMatch(/command「go」在 contributes\.commands 里没有/)
    expect(errs(base({ contributes: { toolbar: [{ id: 'a', title: 'A', popup: '../../x.html' }] } }))[0]).toMatch(/插件文件夹里的网页/)
    expect(errs(base({ run: 'in-app', main: '/etc/passwd' }))[0]).toMatch(/相对路径/)
  })

  it('在软件里运行的才有 main、app；不认识的 contributes 先不出现，只提醒', () => {
    expect(errs(base({ main: 'main.js' }))[0]).toMatch(/只有在画布笔记里运行的插件/)
    const r = ok(base({ run: 'in-app', main: 'main.js', contributes: { slash: [] } }))
    expect(r.spec.main).toBe('main.js')
    expect(r.warnings).toContain('contributes.slash 这一版还不认，先不出现')
  })

  it('设置项：类型和默认值对得上，没给默认值用这一类的空值', () => {
    const r = ok(base({ settings: [{ key: 'shelf', type: 'select', title: '书架', options: ['reading', 'all'], default: 'reading' }, { key: 'on', type: 'toggle', title: '开' }] }))
    expect(r.spec.settings).toEqual([
      { key: 'shelf', type: 'select', title: '书架', options: ['reading', 'all'], default: 'reading' },
      { key: 'on', type: 'toggle', title: '开', default: false },
    ])
    expect(errs(base({ settings: [{ key: 'n', type: 'number', default: 'x' }] }))).toContain('设置 n 的 default 和 type 对不上')
  })

  it('版本号比大小', () => {
    expect(compareVersions('0.5.21', '0.6.0')).toBeLessThan(0)
    expect(compareVersions('0.6', '0.6.0')).toBe(0)
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
  })
})

describe('自带插件和示例插件的清单都读得过', () => {
  const root = join(__dirname, '..', '..', '..')
  it('拦广告：作用在网页、在软件里运行、要网络层拦请求', () => {
    const r = ok(JSON.parse(readFileSync(join(root, 'apps/notes/plugins/adblock/manifest.json'), 'utf8')), { builtin: true, appVersion: '0.5.21' })
    expect(r.spec).toMatchObject({ name: '拦广告', actsOn: 'web', run: 'in-app', privileges: ['net.block'], permissions: [] })
    expect(defaultPlacement(r.spec)).toEqual({ webBar: true, toolbar: false })
  })
  it('说明页的最小示例「字数统计」：只要读正在看的这一篇，顶栏一颗', () => {
    const r = ok(JSON.parse(readFileSync(join(root, 'docs/plugins/word-count/manifest.json'), 'utf8')), { appVersion: '0.5.21' })
    expect(r.warnings).toEqual([])
    expect(r.spec).toMatchObject({ actsOn: 'app', permissions: ['notes.active'], contributes: { toolbar: [{ id: 'count', title: '字数统计', popup: 'popup.html' }] } })
    expect(canvasLines(r.spec)).toEqual([{ label: '读你正在看的这一篇', atUse: false }])
  })
})

describe('接口表', () => {
  it('17 组每组都有接口；每个接口名都是「组.名字」', () => {
    expect(GROUPS).toHaveLength(17)
    for (const g of GROUPS) expect(Object.keys(METHODS).some((m) => m.startsWith(`${g}.`))).toBe(true)
    for (const m of Object.keys(METHODS)) expect([...GROUPS, 'permissions']).toContain(m.split('.')[0])
  })
  it('makeApi 按表拼出接口：方法交给 call，事件交给 on，ai.ask 的 onText 按请求号对上', async () => {
    const calls: [string, unknown[]][] = []
    const subs = new Map<string, (p: unknown) => void>()
    const api = makeApi(
      async (m, a) => {
        calls.push([m, a])
        if (m === 'ai.ask') {
          subs.get('ai.onText')?.({ req: a[1], delta: '你' })
          subs.get('ai.onText')?.({ req: 'other', delta: 'x' })
          return '你好'
        }
        return null
      },
      (ev, cb) => (subs.set(ev, cb), () => subs.delete(ev)),
    )
    await api.notes.append('a.md', '一段')
    expect(calls[0]).toEqual(['notes.append', ['a.md', '一段']])
    const off = api.events.on('note.saved', () => undefined)
    expect(subs.has('events.note.saved')).toBe(true)
    off()
    const got: string[] = []
    expect(await api.ai.ask({ prompt: '问' }, { onText: (d) => got.push(d) })).toBe('你好')
    expect(got).toEqual(['你'])
    expect(subs.has('ai.onText')).toBe(false)
  })
})
