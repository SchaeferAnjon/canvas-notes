/**
 * 左栏的设置（摘到活动栏的文件夹、文件夹的图标和颜色）在界面这边的一份：活动栏、目录树、文件夹首页的头、图标弹层共用。
 * 改的时候先在这份上照做（界面马上变），再把「做了哪个操作」交主进程，主进程在 .canvas-notes/左栏.json 现在的内容上照做。
 */
import { useSyncExternalStore } from 'react'
import type { FolderEntry } from '../../shared/folder-home'
import { applyLeft, defaultLeft, FOLDER_COLORS, type LeftConfig, type LeftOp, lookOf } from '../../shared/left'
import { folderIcon } from '../folder-home/icons'

let cfg: LeftConfig = defaultLeft()
/** 有组件首页的文件夹在 .首页.json 里选过的图标和颜色（老的设法）：左栏.json 里没设时用它 */
let homes = new Map<string, FolderEntry>()
let version = 0
/** 界面这边改过几次（每次 updateLeft 加一）：读回来的那次如果是在这之前发出去的，读到的可能是改之前的文件 */
let edits = 0
/** 还没写完的几次 */
let writing = 0
/** 写一个接一个发：前一次写完才发下一次，主进程那边落盘的顺序就是点的顺序 */
let queue: Promise<unknown> = Promise.resolve()
/** 写的时候有重读被丢了（那段时间里主进程也可能改了，比如文件夹改名跟着换路径）：都写完了再读一次 */
let missed = false
const subs = new Set<() => void>()
const emit = () => {
  version++
  for (const s of subs) s()
}

/**
 * 打开库、库里文件变了（拉下来别的电脑改的、文件夹改名挪走）时重读。
 * 发出去的时候有没写完的、或者读的这段时间里界面又改了，读回来的可能是改之前的文件：不拿它盖掉界面上刚改的，等都写完了再读一次
 */
export async function loadLeft() {
  const at = edits
  const busy = writing > 0
  const c = await window.cnFolder.left()
  if (busy || writing > 0 || at !== edits) {
    missed = true
    return
  }
  cfg = c
  emit()
}

export const leftConfig = () => cfg

/**
 * 做一个左栏操作：先在界面上现在这份上照做（马上画出来），再排队交主进程，主进程在盘上现在的设置上照做（同时 AI 改名挪走的路径也留下）。
 * 写回来的是主进程做完的整份：只在这之后界面没再改过时才用，不然等最后那次回来
 */
export async function updateLeft(op: LeftOp) {
  const next = applyLeft(cfg, op)
  if (next === cfg) return
  cfg = next
  const at = ++edits
  emit()
  writing++
  const write = queue.then(() => window.cnFolder.doLeft(op))
  queue = write.catch(() => undefined)
  try {
    const saved = await write
    if (at === edits) {
      cfg = saved
      emit()
    }
  } finally {
    writing--
  }
  if (!writing && missed) {
    missed = false
    void loadLeft()
  }
}

export function setHomeLooks(list: FolderEntry[]) {
  homes = new Map(list.map((f) => [f.folder, f]))
  emit()
}

export function useLeft(): LeftConfig {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
  return cfg
}

/** 一个文件夹现在的图标和颜色：自己设的 → 首页里选过的 → 默认（课程书架、收件箱、普通文件夹） */
export function folderLook(folder: string): { icon: string; color: string | null; own: boolean } {
  const own = cfg.looks[folder]
  if (own) return { ...lookOf(cfg, folder), own: true }
  const h = homes.get(folder)
  // 只认挑过颜色的（没挑过的是默认图标，课程的 sigma 在树上不如书架好认）
  if (h?.color) return { icon: folderIcon(h.icon), color: h.color, own: false }
  return { ...lookOf(cfg, folder), own: false }
}

export const colorHex = (c: keyof typeof FOLDER_COLORS) => FOLDER_COLORS[c]
