/**
 * 视频那一处跟 AI 的问答记进哪（剪藏去处重新设计第 9 节，2026-11-27 用户定：问 AI 记的和剪藏进同一篇，推翻 11-26 晚的「两套」）：
 * 这个网站配对的那篇本身；还没配对先问一次（同剪藏的小菜单、选择框），新建那篇名字是视频标题、属性带「视频: 网址」。
 * 问框（ask-card.ts）和 AI 标签里接着问的（reading/store 的 noteAsk）共用。
 */
import { safeTitle, videoAt, watchUrl } from '../../shared/video'
import type { PopAnchor } from '../pop-place'
import { settleNote, targetNow } from '../web-notes/flow'
import { videoTitleOf } from './store'

/** 现在挂在哪篇（界面显示用，不问） */
export function videoParentNow(url: string): string | null {
  const v = videoAt(url)
  return v ? targetNow(watchUrl(v)) : null
}

/** 要记了：配对的那篇；还没配对先问一次（at：小菜单挂在哪，没有是选择框），选了就配成一对。取消是 null */
export async function videoParent(url: string, title: string, at: PopAnchor | null = null): Promise<string | null> {
  const v = videoAt(url)
  if (!v) return null
  const u = watchUrl(v)
  const n = await settleNote(u, at, safeTitle(title || videoTitleOf(url) || ''), { 视频: u }) // 不翻：写进文件的属性名
  return n?.path ?? null
}
