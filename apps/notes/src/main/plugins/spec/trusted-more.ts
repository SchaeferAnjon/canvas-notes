/**
 * 受信任插件在主进程里多拿的几组（task-ubzwo B 线，类型在 @cn/plugin-api 的 services、vault、intercept、cli、secrets、rail、browser）：
 * 都是软件已有的那一套（库、Git、截获网页请求、本机 AI 命令行、Key 存放、AI 工具表、书签和新标签页），这里只接成插件拿得到的样子。
 * 只给自带插件的两项（web.intercept、ai.cli）清单里没写的一用就报错。
 */
import { cleanKey, KeyStore } from '@cn/ai-engines'
import * as git from '@cn/git'
import type { Privilege } from '@cn/plugin-api'
import type { MainContext } from '@cn/plugin-api/main'
import { railOf } from '@cn/plugin-api'
import { safeStorage } from 'electron'
import { join } from 'node:path'
import { aiErrorCode } from '../../../shared/ai-errors'
import { catName } from '../../../shared/categories'
import { onVaultLang } from '../../../shared/i18n/vault'
import type { PluginManifest } from '../../../shared/plugins'
import { logActivity } from '../../activity'
import { localStamp } from '../../vault'
import { webLibrary } from '../../web'
import { extLocal, laterHas, laterToggle, newtabInfo, onOpenOptions, setExtLocal } from '../../web/bookmarkkeeper'
import { onTapped, tap, watchTap } from '../../web/tap'
import { addAiTool } from '../ai-tools'
import { FAST_MODEL } from '../cli'
import type { PluginHost } from '../host'

type More = Pick<MainContext<unknown>, 'vault' | 'intercept' | 'cli' | 'aiErrorCode' | 'secrets' | 'rail' | 'aiTools' | 'browser'>

export interface MoreDeps {
  id: string
  manifest: unknown
  /** 插件表那一行（最右一列那一格的网址在这里换） */
  row: PluginManifest
  host: PluginHost<unknown>
  /** 插件的回调包一层看门的 */
  guard<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R
  /** 清单里没写这项权力就报错 */
  need(p: Privilege): void
  testMode: boolean
}

export function moreMainContext(d: MoreDeps): More {
  const { host, guard } = d
  const vault = () => host.vault()
  let keys: KeyStore | null = null
  // Key 加密后存在插件文件夹里，加密钥匙在钥匙串（safeStorage）；测试实例只放内存，不碰真的钥匙串
  const keyStore = () =>
    (keys ??= d.testMode
      ? new KeyStore(null, null)
      : new KeyStore(join(host.dir, 'keys.json'), {
          encrypt: (s) => {
            if (!safeStorage.isEncryptionAvailable()) throw new Error('本机钥匙串暂时不可用，Key 未保存')
            return safeStorage.encryptString(s)
          },
          decrypt: (b) => safeStorage.decryptString(b),
        }))
  return {
    vault: {
      isOpen() {
        try {
          vault()
          return true
        } catch {
          return false
        }
      },
      root: () => vault().root,
      abs: (rel) => vault().abs(rel),
      rel: (abs) => vault().rel(abs),
      read: async (path) => (await vault().read(path)).text,
      async write(path, text, base) {
        const r = await vault().write(path, text, base)
        return r.ok ? { ok: true } : { ok: false, diskText: r.diskText }
      },
      create: (folder, name, text) => vault().create(folder, name, text),
      search: async (q, limit) => (await vault().search(q, limit)).map((h) => ({ path: h.path })),
      async commitPending(paths) {
        const root = vault().root
        const pending = (await git.status(root)).filter((s) => paths.includes(s.path))
        if (pending.length) await git.commitPaths(root, paths, git.describeChanges(pending))
      },
      commit: (paths, message) => git.commitPaths(vault().root, paths, message),
      noteChanged: (path, text) => host.noteChanged(path, text),
      filesChanged: () => host.filesChanged(),
      logActivity: (kind, path) => logActivity(vault().root, { t: Date.now(), kind, path }),
      stamp: (date) => localStamp(date),
      folder: (cat) => catName(cat),
      onLangChanged: (cb) => onVaultLang(guard(cb)),
    },
    intercept: {
      watch(patterns) {
        d.need('web.intercept')
        watchTap(patterns)
      },
      attach(wc) {
        d.need('web.intercept')
        return tap(wc)
      },
      onResponse(cb) {
        d.need('web.intercept')
        return onTapped(guard(cb))
      },
    },
    cli() {
      d.need('ai.cli')
      const c = host.cli()
      return { fastModel: FAST_MODEL, state: (id) => c.state(id), ask: (...a) => c.ask(...a) }
    },
    aiErrorCode: (raw, status) => aiErrorCode(raw, status),
    secrets: {
      has: (id) => keyStore().has(id),
      get: (id) => keyStore().get(id),
      tail: (id) => keyStore().tail(id),
      set: (id, raw) => keyStore().set(id, cleanKey(raw)),
      delete: (id) => keyStore().delete(id),
    },
    rail: {
      setUrl(id, url) {
        if (!railOf(d.manifest).some((r) => r.id === id) || !d.row.entry) throw new Error(`清单 contributes.rail 里没有 ${id}`)
        d.row.entry = { ...d.row.entry, url }
      },
    },
    aiTools: {
      add: (tool) => addAiTool(d.id, { ...tool, label: guard(tool.label), run: guard(tool.run) }),
    },
    browser: {
      bookmarks: {
        all: () => webLibrary().bookmarks.all(),
        add: (b) => void webLibrary().bookmarks.add(b),
        update: (id, patch) => void webLibrary().bookmarks.update(id, patch),
        remove: (id) => void webLibrary().bookmarks.remove(id),
      },
      history: { lastVisits: () => webLibrary().history.lastVisits() },
      newTab: {
        info: () => newtabInfo(),
        local: (key) => extLocal(key),
        setLocal: (patch) => setExtLocal(patch),
        laterHas: (url) => laterHas(url),
        laterToggle: (page) => laterToggle(page),
        onOpenOptions: (fn) => onOpenOptions(guard(fn)),
      },
    },
  }
}
