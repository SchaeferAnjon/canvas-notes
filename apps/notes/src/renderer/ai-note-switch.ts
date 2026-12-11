/**
 * 记笔记开关在界面这边（shared/ai-note.ts 说明）：五样「在看什么」的开关，从库里 .canvas-notes/ai-note.json 读一次、记在模块里，
 * 读 PDF 的 AI（ReadingAi）、别处的 AI 对话（AiPanel）、视频问框共用；换库时重读（resetNoteSwitches）。
 */
import { useSyncExternalStore } from 'react'
import { DEFAULT_SWITCH, type NoteKind, type NoteSwitch } from '../shared/ai-note'

let all: Record<NoteKind, NoteSwitch> = DEFAULT_SWITCH
let loaded: Promise<void> | null = null
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())

function load() {
  loaded ??= window.cnReading
    .noteSwitches()
    .then((s) => {
      all = s
      tell()
    })
    .catch((e: unknown) => {
      // 读不到（还没开库）：照默认，下次再读
      loaded = null
      console.error('读记笔记开关失败', e)
    })
  return loaded
}

/** 换库了：下次用到时重读 */
export function resetNoteSwitches() {
  loaded = null
  all = DEFAULT_SWITCH
  tell()
  void load()
}

/** 现在的开关（发问那一刻用它定这一问记不记） */
export function noteSwitchNow(kind: NoteKind): NoteSwitch {
  void load()
  return all[kind]
}

/** 等读好再拿（发问时还没读到文件的那一次） */
export async function noteSwitchReady(kind: NoteKind): Promise<NoteSwitch> {
  await load()
  return all[kind]
}

export function useNoteSwitch(kind: NoteKind): NoteSwitch {
  void load()
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => all[kind],
  )
}

/** 最近拨的那一下是第几下：早拨的那一下写完回来时，后面已经又拨过了，就不拿它回来的盖界面（task-wejy8） */
let lastSet = 0

/**
 * 拨一颗：先改界面，再写进库里（写不成退回去、报错交给调用的）。
 * 库里写一次要提交一次（机器忙时几百毫秒）：接连拨两颗（记笔记、再拨旁支）时，第一下写完回来的是第二下之前的样子，
 * 以前照它盖界面，第二颗跳回去，要等第二下写完才又对（e2e 三颗连着点时等不到）。只拿最后一下回来的
 */
export async function setNoteSwitch(kind: NoteKind, s: NoteSwitch): Promise<void> {
  const was = all
  const me = ++lastSet
  all = { ...all, [kind]: s }
  tell()
  try {
    const saved = await window.cnReading.setNoteSwitch(kind, s)
    if (me !== lastSet) return
    all = saved
    tell()
  } catch (e) {
    if (me === lastSet) {
      all = was
      tell()
    }
    throw e
  }
}
