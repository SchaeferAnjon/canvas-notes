/**
 * 界面这边照插件规范装的插件：插件表（主进程推过来就刷新）、插件放在底栏的一项和后台在做的事、插件的命令进 ⌘K、
 * 插件要中间开一篇 / 右栏开网址 / 说一句。主进程在 main/plugins/spec/，说的话见 shared/plugin-spec.ts。
 *
 * 给顶栏线用的：usePluginRows()（每个插件的清单、默认位置、开没开、自动停用的原因）、useToolbarItems()（清单 contributes.toolbar 里的顶栏图标）。
 */
import { keyText } from '@cn/plugin-api'
import { showToast } from '@cn/design/toast'
import { useEffect, useSyncExternalStore } from 'react'
import { t as tNow } from '../../../shared/i18n'
import type { PluginRow, PluginUiMessage } from '../../../shared/plugin-spec'
import type { PaletteCommand } from '../../Palette'
import type { Job } from '../../shell/StatusBar'
import { centerNow } from '../../video/store'
import { webHost } from '../host'

let rows: PluginRow[] = []
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
let wired = false

/** 底栏上插件放的一项（plugin/id → 字） */
let items = new Map<string, { plugin: string; name: string; id: string; text: string; tooltip?: string }>()
/** 插件后台在做的事 */
let tasks = new Map<string, { plugin: string; name: string; id: string; title: string; done: number; total: number | null; text?: string }>()

function onUi(m: PluginUiMessage) {
  if (m.kind === 'status') {
    const next = new Map(items)
    if (m.text === null) next.delete(`${m.plugin}/${m.id}`)
    else next.set(`${m.plugin}/${m.id}`, { plugin: m.plugin, name: m.name, id: m.id, text: m.text, ...(m.tooltip ? { tooltip: m.tooltip } : {}) })
    items = next
  } else if (m.kind === 'task') {
    const next = new Map(tasks)
    if (m.finished) next.delete(`${m.plugin}/${m.id}`)
    else next.set(`${m.plugin}/${m.id}`, { plugin: m.plugin, name: m.name, id: m.id, title: m.title, done: m.done, total: m.total, ...(m.text ? { text: m.text } : {}) })
    tasks = next
    // 插件后台做完的事：底栏那一格（task-vv9nd）
    if (m.finished && m.text) showToast({ key: `plugin-${m.plugin}`, at: 'bar', tone: 'ok', text: m.text, nonce: Date.now() })
  } else if (m.kind === 'notice') showToast({ key: 'plugin-notice', text: m.text, nonce: Date.now() })
  else if (m.kind === 'open-note') centerNow()?.open(m.path)
  else if (m.kind === 'open-url') {
    webHost()?.show()
    webHost()?.open(m.url, m.newTab)
  }
  emit()
}

function wire() {
  if (wired) return
  wired = true
  window.cnPluginSpec.onRows((r) => ((rows = r), emit()))
  window.cnPluginSpec.onUi(onUi)
  // 插件规范检查出的问题（后台读插件时）：底栏那一格（task-vv9nd）
  window.cnPluginSpec.onNotice((text) => showToast({ key: 'plugin-spec', at: 'bar', tone: 'warn', text, nonce: Date.now(), testId: 'plugin-spec-notice' }))
  void window.cnPluginSpec.rows().then((r) => ((rows = r), emit()))
}

function useStore<T>(get: () => T): T {
  useEffect(wire, [])
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    get,
  )
}

/** 插件表的一行一行（自带的、本机文件夹装的、从 Chrome 来的） */
export const usePluginRows = (): PluginRow[] => useStore(() => rows)
/** 不在 React 里取插件表（顶栏线 plugins/place.ts 算默认位置；先用 usePluginRows 订上，或 onPluginRows） */
export const pluginRowsNow = (): PluginRow[] => rows

/** 插件表变了（不在 React 里：网页选中工具条照它重发） */
export function onPluginRows(cb: () => void): () => void {
  wire()
  subs.add(cb)
  return () => subs.delete(cb)
}

/** 插件表变了以后自己刷新一下（装好、开关以后主进程也会推） */
export function setRows(r: PluginRow[]) {
  rows = r
  emit()
}

export interface ToolbarItem {
  plugin: PluginRow
  id: string
  title: string
  /** 点了弹的小窗：插件页面的网址（chrome-extension://<插件>/popup.html） */
  popup?: string
  /** 点了直接跑的命令 */
  command?: string
}

/** 清单里写了的顶栏图标（开着的插件，别人的插件）；放哪、固定没有由顶栏线定 */
export function useToolbarItems(): ToolbarItem[] {
  const all = usePluginRows()
  return all
    .filter((r) => r.enabled && r.source !== 'builtin')
    .flatMap((r) => r.spec.contributes.toolbar.map((t) => ({ plugin: r, id: t.id, title: t.title, ...(t.popup ? { popup: `chrome-extension://${r.id}/${t.popup}` } : {}), ...(t.command ? { command: t.command } : {}) })))
}

/** 插件清单 contributes.commands 里的命令进 ⌘K（点了交给插件的 commands.onRun），清单里写了默认键的带上 */
export function usePluginSpecCommands(): PaletteCommand[] {
  const all = usePluginRows()
  return all
    .filter((r) => r.enabled && r.source !== 'builtin')
    .flatMap((r) =>
      r.spec.contributes.commands.map((c) => {
        // 清单里写的默认键（Alt+Cmd+L → ⌥⌘L）进命令表：设置 › 快捷键里能改、查冲突（task-ubzwo）
        const keys = c.keys ? keyText(c.keys) : null
        return { id: `plugin:${r.id}:${c.id}`, name: c.title, hint: r.name, icon: 'extensions' as const, ...(keys ? { keys } : {}), run: () => window.cnPluginSpec.runCommand(r.id, c.id) }
      }),
    )
}

/** 插件放在底栏的一项、后台在做的事（StatusBar 的 jobs）：后台的事点开写是哪个插件、有「停止」 */
export function usePluginJobs(): Job[] {
  const its = useStore(() => items)
  const ts = useStore(() => tasks)
  return [
    // 点开写是哪个插件放的（有详情的一项两种底栏都单独写出来，不收进「后台 N 件」）
    ...[...its.values()].map((i) => ({
      id: `plugin-${i.plugin}-${i.id}`,
      icon: 'note' as const,
      text: i.text,
      detail: (
        <div className="pls-task">
          <span className="truncate">{i.tooltip ? `${i.name} · ${i.tooltip}` : i.name}</span>
        </div>
      ),
    })),
    ...[...ts.values()].map((x) => ({
      id: `plugin-task-${x.plugin}-${x.id}`,
      icon: 'note' as const,
      text: x.text ? `${x.title} · ${x.text}` : x.title,
      ...(x.total ? { progress: { done: x.done, total: x.total } } : {}),
      detail: (
        <div className="pls-task">
          <span className="truncate">{x.name}</span>
          <button type="button" className="btn btn-sm" onClick={() => window.cnPluginSpec.stopTask(x.plugin, x.id)}>
            {tNow('停止')}
          </button>
        </div>
      ),
    })),
  ]
}
