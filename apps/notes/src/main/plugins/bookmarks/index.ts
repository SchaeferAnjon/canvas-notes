/**
 * 书签管家主进程这半：和内置浏览器用同一份书签（<userData>/web/bookmarks.json），多了标签和备注；
 * 「上次访问」从浏览历史里查；「存进库」把选中的书签每个存成收件箱里的一篇，一次提交。
 * 新网页标签是 BookmarkKeeper 自己的新标签页（main/web/bookmarkkeeper/）；「稍后再看」放进它的「Saved for later」。
 * 设置整页（task-0cdg7）：新标签页的情况（快捷书签存在哪、版本）、整理书签页「AI 整理」用的模型（存在 BookmarkKeeper 自己的 storage.local，
 * 和它的整理书签页同一份；Key 只给界面最后 4 位）、测试连接；BookmarkKeeper 页面要开它自己的设置页时改开这里。
 * 界面那半在 renderer/plugins/bookmarks/。
 */
import * as git from '@cn/git'
import { net } from 'electron'
import { AI_PROVIDERS, aiConfigOf, type BkAiInfo, type BkAiTest, BOOKMARKS, bookmarkNote, type BookmarkRow, normalizeNote, normalizeTags } from '../../../shared/plugins/bookmarks'
import { INBOX, mdUrl } from '../../../shared/layout'
import { logActivity } from '../../activity'
import { localStamp } from '../../vault'
import { webLibrary } from '../../web'
import { extLocal, laterHas, laterToggle, newtabInfo, onOpenOptions, setExtLocal } from '../../web/bookmarkkeeper'
import type { MainPlugin } from '../host'

interface SaveArg {
  id?: unknown
  title?: unknown
  url?: unknown
  folder?: unknown
  tags?: unknown
  note?: unknown
}

export const bookmarksPlugin: MainPlugin<Record<string, never>> = {
  manifest: BOOKMARKS,
  normalizeSettings: () => ({}),
  setup(host) {
    const rows = (): BookmarkRow[] => {
      const { bookmarks, history } = webLibrary()
      const seen = history.lastVisits()
      return bookmarks.all().map((b) => ({ ...b, lastVisit: seen.get(b.url) ?? 0 }))
    }

    host.handle('list', () => rows())

    // 「⋯ › 稍后再看」：放进 BookmarkKeeper 新标签页自己的「Saved for later」
    const page = (p: unknown) => {
      const x = (p ?? {}) as { url?: unknown; title?: unknown }
      if (typeof x.url !== 'string' || !/^https?:/.test(x.url)) throw new Error('只有网页能稍后再看')
      return { url: x.url, title: typeof x.title === 'string' ? x.title : x.url }
    }
    host.handle('laterHas', (_ctx, p) => laterHas(page(p).url))
    host.handle('laterToggle', (_ctx, p) => laterToggle(page(p)))

    /** 有 id 改那一个；没有 id 按网址收藏（网址已经有了就改那一个） */
    host.handle('save', (_ctx, arg) => {
      const a = (arg ?? {}) as SaveArg
      if (typeof a.url !== 'string' || typeof a.title !== 'string') throw new Error('书签参数不对')
      const patch = {
        title: a.title.trim(),
        url: a.url,
        ...(typeof a.folder === 'string' ? { folder: a.folder } : {}),
        tags: normalizeTags(a.tags),
        note: normalizeNote(a.note),
      }
      const { bookmarks } = webLibrary()
      const id = typeof a.id === 'string' ? a.id : bookmarks.all().find((b) => b.url === a.url)?.id
      if (id) bookmarks.update(id, patch)
      else bookmarks.add(patch)
      return rows()
    })

    host.handle('remove', (_ctx, id) => {
      if (typeof id !== 'string') throw new Error('书签参数不对')
      webLibrary().bookmarks.remove(id)
      return rows()
    })

    // 设置整页「常规」：快捷书签存在哪（iCloud 还是本机）、BookmarkKeeper 的版本
    host.handle('home', () => {
      const n = newtabInfo()
      return { version: n.version ?? null, icloud: n.quickLinks?.icloud ?? null }
    })

    // 设置整页「AI 整理」：读、改、测试连接（Key 只回最后 4 位，整串只在主进程和 BookmarkKeeper 的页面里用）
    const aiInfo = (): BkAiInfo => {
      const c = aiConfigOf(extLocal('aiConfig'))
      return { provider: c.provider, baseUrl: c.baseUrl, model: c.model, keyTail: c.apiKey ? c.apiKey.slice(-4) : null }
    }
    host.handle('aiConfig', () => aiInfo())
    host.handle('setAiConfig', (_ctx, arg) => {
      const a = (arg ?? {}) as Record<string, unknown>
      const c = aiConfigOf(extLocal('aiConfig'))
      if (typeof a.provider === 'string') {
        const p = AI_PROVIDERS.find((x) => x.id === a.provider)
        if (!p) throw new Error('没有这个服务商')
        // 换服务商：地址和模型换成它的默认（同 BookmarkKeeper 设置页的 applyProviderDefaults）
        if (p.id !== c.provider) Object.assign(c, { provider: p.id, baseUrl: p.baseUrl, model: p.defaultModel })
      }
      if (typeof a.baseUrl === 'string') c.baseUrl = a.baseUrl.trim()
      if (typeof a.model === 'string') c.model = a.model.trim()
      if (typeof a.apiKey === 'string') c.apiKey = a.apiKey.trim()
      if (a.apiKey === null) c.apiKey = ''
      setExtLocal({ aiConfig: c })
      return aiInfo()
    })
    host.handle('aiTest', async (): Promise<BkAiTest> => {
      const c = aiConfigOf(extLocal('aiConfig'))
      if (!c.apiKey) return { ok: false, error: '未填写 API Key' }
      if (!c.baseUrl) return { ok: false, error: '未填写 API 地址' }
      const t0 = Date.now()
      try {
        const res = await net.fetch(`${c.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` },
          // 同 BookmarkKeeper 设置页的「测试连接」：只让它回两个字
          body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: '请只回复两个字：正常' }], max_tokens: 16, temperature: 0.2 }),
          signal: AbortSignal.timeout(20_000),
        })
        const body = await res.text()
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}${body ? '：' + body.slice(0, 120) : ''}` }
        const text = String((JSON.parse(body) as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content ?? '').trim()
        return { ok: true, ms: Date.now() - t0, text: text.slice(0, 20) }
      } catch (e) {
        const err = e as Error
        return { ok: false, error: err.name === 'TimeoutError' ? '20 秒没有回应' : err.message }
      }
    })

    // BookmarkKeeper 页面要开它自己的设置页：开这里的设置整页（界面那半 renderer/plugins/bookmarks/ 听这个）
    onOpenOptions((page) => host.emit('open-settings', page))

    host.handle('toVault', async (_ctx, ids) => {
      if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) throw new Error('先选几个书签')
      const v = host.vault()
      const all = webLibrary().bookmarks.all()
      const picked = (ids as string[]).map((id) => all.find((b) => b.id === id)).filter((b) => !!b)
      if (!picked.length) throw new Error('选的书签已经不在了')
      const stamp = localStamp(new Date())
      const paths: string[] = []
      for (const b of picked) paths.push(await v.create(INBOX, b.title.slice(0, 60) || '书签', bookmarkNote(b, stamp, mdUrl)))
      const subject = picked.length === 1 ? `书签保存到库：${picked[0]!.title.slice(0, 50)}` : `书签保存到库：${picked.length} 个`
      const hash = await git.commitPaths(v.root, paths, subject)
      for (const path of paths) await logActivity(v.root, { t: Date.now(), kind: 'clip', path })
      host.filesChanged()
      return { paths, commit: hash }
    })
  },
}
