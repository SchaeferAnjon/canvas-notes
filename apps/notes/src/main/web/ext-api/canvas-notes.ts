/**
 * chrome.canvasNotes（画布笔记自己的 17 组接口）在插件后台和插件页面里的那一半走这里：预加载 preload/ext-api.ts 只给清单里有 canvas_notes 的插件放上它，
 * 调用都是 'canvasNotes.<组>.<方法>'，先过 main/plugin-api/gate.ts 查能力，再交给 main/plugin-api 的实现。
 * 发给插件的事件（commands.onRun、events.note.saved……）走 events.ts，名字前面加 canvasNotes.。
 */
import { METHODS } from '@cn/plugin-api/methods'
import type { Session } from 'electron'
import { check, type GateDeps, mayHear } from '../../plugin-api/gate'
import type { PluginApi } from '../../plugin-api'
import type { ExtApis } from './index'

/** onOk：插件好好调成了一次（连着出错的数从 0 数起，registry.ts） */
export function registerCanvasNotes(apis: ExtApis, ses: Session, api: () => PluginApi, gate: GateDeps, onOk: (extId: string) => void) {
  for (const [method, rule] of Object.entries(METHODS)) {
    if (rule.event) continue
    apis.register(`canvasNotes.${method}`, async ({ extId }, ...args) => {
      const who = await check(gate, extId, method, args)
      const r = await api().call(who, method, args)
      onOk(extId)
      return r
    })
  }
  /** 发一个事件：to 给了只发给它；不给发给每个有 canvas_notes、能听这个事件的插件 */
  return (to: string | null, event: string, payload: unknown) => {
    for (const ext of ses.extensions.getAllExtensions()) {
      if (to && ext.id !== to) continue
      const p = gate.plugin(ext.id)
      if (!p || !(ext.manifest as { canvas_notes?: unknown }).canvas_notes) continue
      if (!mayHear(p.spec, event)) continue
      apis.events.emit(ext.id, `canvasNotes.${event}`, payload)
    }
  }
}
