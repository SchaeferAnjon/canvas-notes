/**
 * 照规范写的受信任插件（在软件里运行）接到主进程的插件表上：插件交来 manifest.json 和 '@cn/plugin-api/main' 的 MainEntry，
 * 这里给它 MainContext（软件的本事经这一层交给它，插件不引软件里面的代码），换成插件表认的 MainPlugin。
 * - 插件的每个入口（activate、登记的方法、网络钩子）都经看门（watchdog.ts）：卡住主进程时记下是它；
 * - 只给自带插件的权力（canvas_notes.privileged）：清单里写了才给，没写的一调就报错。
 */
import type { CanvasNotesApi } from '@cn/plugin-api'
import { readManifest, type PluginSpec } from '@cn/plugin-api/manifest'
import type { MainContext, MainEntry, RequestHooks } from '@cn/plugin-api/main'
import type { Session, WebContents } from 'electron'
import type { PluginManifest, PluginPermission } from '../../../shared/plugins'
import type { MainPlugin, PluginHost } from '../host'
import { railOf } from '@cn/plugin-api'
import { mainAi, mainTabs, mainVideo } from './main-host'
import { moreMainContext } from './trusted-more'
import type { Watchdog } from './watchdog'
import { mainServices } from '../services'

export interface TrustedDeps {
  watchdog: Watchdog
  /** 这个插件拿到的公开接口（受信任的不查能力） */
  api(id: string): CanvasNotesApi
  session(): Session
  isAppPage(wc: WebContents): boolean
  /** 内置浏览器分区的请求处理链（web/web-request-chain.ts） */
  requests(ses: Session): RequestHooks
  testMode: boolean
  appVersion: string
  /** 插件自己改自己的设置：存下、界面和网页都知道 */
  setSettings(id: string, patch: Record<string, unknown>): void
}

/** 新规范的能力换成插件表还在用的老说法（设置 › 插件那一行；其余七个插件改完后老说法去掉） */
export function oldPermissions(spec: PluginSpec, web: boolean): PluginPermission[] {
  const out: PluginPermission[] = []
  if (spec.permissions.includes('notes.read') || spec.permissions.includes('notes.active')) out.push('notes:read')
  if (spec.permissions.includes('notes.write') || spec.optionalPermissions.includes('notes.edit')) out.push('notes:write')
  // 问 AI、在软件里运行的（拦广告取规则列表）都要联网
  if (spec.permissions.includes('ai') || spec.run === 'in-app') out.push('net')
  // 照老说法的先后（剪藏、课程笔记的「权限」那一页一行一行照它列）
  if (web) out.push('page')
  return out
}

/** 读自带插件的清单：读不过是我们自己写错了，直接报错 */
export function builtinSpec(manifest: unknown, appVersion?: string): PluginSpec {
  const r = readManifest(manifest, { builtin: true, ...(appVersion ? { appVersion } : {}) })
  if (!r.ok) throw new Error(`自带插件的 manifest.json 不对：${r.errors.join('；')}`)
  return r.spec
}

export function trustedPlugin<S>(manifest: unknown, entry: MainEntry<S>, deps: TrustedDeps): MainPlugin<S> & { spec: PluginSpec } {
  const spec = builtinSpec(manifest, deps.appVersion)
  if (spec.run !== 'in-app') throw new Error(`插件 ${entry.id} 不是在画布笔记里面运行的（run: "in-app"）`)
  const raw = manifest as { host_permissions?: unknown[] }
  const web = Array.isArray(raw.host_permissions) && raw.host_permissions.length > 0
  const pm: PluginManifest = { id: entry.id, name: spec.name, description: spec.description, permissions: oldPermissions(spec, web) }
  // 最右一列那一格（清单 contributes.rail，一个插件一格）
  const rail = railOf(manifest)[0]
  if (rail) pm.entry = { name: rail.title, icon: rail.icon, url: rail.url }
  const { watchdog } = deps
  const guard = <A extends unknown[], R>(fn: (...a: A) => R) => watchdog.wrap(entry.id, fn)
  const need = (p: (typeof spec.privileges)[number]) => {
    if (!spec.privileges.includes(p)) throw new Error(`插件「${spec.name}」的清单里没有 privileged: "${p}"`)
  }
  return {
    spec,
    manifest: pm,
    normalizeSettings: (raw) => entry.normalizeSettings(raw),
    ...(entry.fileKeys ? { fileKeys: entry.fileKeys } : {}),
    setup(host) {
      const ctx: MainContext<S> = {
        id: host.id,
        dir: host.dir,
        settings: () => host.settings(),
        enabled: () => host.enabled(),
        handle: (method, fn, opts) => host.handle(method, guard(fn), opts),
        emit: (event, payload) => host.emit(event, payload),
        emitToPage: (wc, event, payload) => host.emitToPage(wc, event, payload),
        appAlive: () => host.appAlive(),
        onQuit: (fn) => host.onQuit(guard(fn)),
        guarded: (fn) => guard(fn),
        web: {
          session: () => deps.session(),
          isAppPage: (wc) => deps.isAppPage(wc),
          requests() {
            need('net.block')
            const chain = deps.requests(deps.session())
            return {
              onBeforeRequest: (fn) => chain.onBeforeRequest(guard(fn)),
              onHeadersReceived: (fn) => chain.onHeadersReceived(guard(fn)),
            }
          },
        },
        testMode: deps.testMode,
        api: deps.api(entry.id),
        video: mainVideo,
        ai: mainAi,
        tabs: mainTabs,
        setSettings: (patch) => deps.setSettings(host.id, patch as Record<string, unknown>),
        services: mainServices,
        ...moreMainContext({ id: entry.id, manifest, row: pm, host: host as PluginHost<unknown>, guard, need, testMode: deps.testMode }),
      }
      watchdog.run(entry.id, () => entry.activate(ctx))
    },
  }
}
