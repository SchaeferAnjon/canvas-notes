/**
 * 别人的插件每调一次 chrome.canvasNotes 先查能力（main/plugin-api/gate.ts，task-ubzwo）：
 * 清单里没写的拒；装时同意的直接过；notes.edit 每次问用户，答允许才过；动网页的按 host_permissions 查网站；事件按能力发。
 */
import { readManifest } from '@cn/plugin-api/manifest'
import { describe, expect, it } from 'vitest'
import { check, hostAllowed, hostsOf, mayHear } from '../src/main/plugin-api/gate'

const plugin = (cn: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const raw = { manifest_version: 3, name: '网页高亮', version: '1.0', ...extra, canvas_notes: cn }
  const r = readManifest(raw)
  if (!r.ok) throw new Error(r.errors.join())
  return { spec: r.spec, hosts: hostsOf(raw) }
}

function deps(p: ReturnType<typeof plugin>, answer = true) {
  const asked: string[] = []
  return {
    asked,
    d: { plugin: () => p, ask: async (_w: unknown, q: string) => (asked.push(q), answer), urlOf: () => 'https://www.coursera.org/learn/ml' },
  }
}

describe('查能力', () => {
  it('没写进清单的拒，说清要写哪一项；写了的直接过、不问', async () => {
    const { d, asked } = deps(plugin({ permissions: ['notes.active'] }))
    await expect(check(d, 'x', 'notes.read', ['a.md'])).rejects.toThrow('要在 manifest.json 的 canvas_notes 里写 notes.read')
    await expect(check(d, 'x', 'notes.create', [{}])).rejects.toThrow('notes.write')
    await expect(check(d, 'x', 'ai.ask', [{}])).rejects.toThrow('ai')
    expect(await check(d, 'x', 'notes.getActive', [])).toEqual({ id: 'x', name: '网页高亮' })
    expect(await check(d, 'x', 'workspace.notice', ['好'])).toEqual({ id: 'x', name: '网页高亮' })
    expect(asked).toEqual([])
  })

  it('读整个库的也能读正在看的这一篇', async () => {
    const { d } = deps(plugin({ permissions: ['notes.read'] }))
    await expect(check(d, 'x', 'notes.getActive', [])).resolves.toBeTruthy()
  })

  it('改写、改名、删除、提交：每次都问用户，说清是哪个插件要动哪一篇；拒绝了就不做', async () => {
    const yes = deps(plugin({ optional_permissions: ['notes.edit'] }), true)
    await check(yes.d, 'x', 'notes.replace', ['课程/第 3 讲.md', { from: 'a', text: 'b' }])
    await check(yes.d, 'x', 'notes.trash', ['课程/第 3 讲.md'])
    await check(yes.d, 'x', 'sync.commit', ['整理'])
    expect(yes.asked).toEqual(['「网页高亮」要改写《第 3 讲》', '「网页高亮」要把《第 3 讲》移到废纸篓', '「网页高亮」要提交库里的改动'])
    const no = deps(plugin({ optional_permissions: ['notes.edit'] }), false)
    await expect(check(no.d, 'x', 'notes.rename', ['a.md', 'b'])).rejects.toThrow('用户没有允许')
    // 没写 optional_permissions 的连问都不问
    const none = deps(plugin({}))
    await expect(check(none.d, 'x', 'notes.trash', ['a.md'])).rejects.toThrow('notes.edit')
    expect(none.asked).toEqual([])
  })

  it('动网页的按 Chrome 的规矩查网站：没写这个网站的拿不到', async () => {
    const some = deps(plugin({}, { host_permissions: ['https://*.coursera.org/*'] }))
    await expect(check(some.d, 'x', 'web.toMarkdown', [])).resolves.toBeTruthy()
    await expect(check(some.d, 'x', 'video.material', ['https://www.youtube.com/watch?v=abc'])).rejects.toThrow('www.youtube.com')
    const all = deps(plugin({}, { content_scripts: [{ matches: ['<all_urls>'], js: ['a.js'] }] }))
    await expect(check(all.d, 'x', 'video.material', ['https://www.youtube.com/watch?v=abc'])).resolves.toBeTruthy()
    expect(hostAllowed(['https://*.coursera.org/*'], 'https://coursera.org/x')).toBe(true)
  })

  it('事件不能当方法调；没有的接口说没有', async () => {
    const { d } = deps(plugin({}))
    await expect(check(d, 'x', 'commands.onRun', [])).rejects.toThrow('没有 chrome.canvasNotes.commands.onRun')
    await expect(check(d, 'x', 'fs.readFile', [])).rejects.toThrow('没有')
  })

  it('库里的变化只发给要了读库的；命令、设置、语言的事件谁都收', () => {
    expect(mayHear(plugin({}).spec, 'events.note.saved')).toBe(false)
    expect(mayHear(plugin({ permissions: ['notes.read'] }).spec, 'events.note.saved')).toBe(true)
    expect(mayHear(plugin({}).spec, 'commands.onRun')).toBe(true)
    expect(mayHear(plugin({}).spec, 'ai.onText')).toBe(false)
    expect(mayHear(plugin({ permissions: ['ai'] }).spec, 'ai.onText')).toBe(true)
  })
})
