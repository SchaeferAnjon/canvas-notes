/**
 * 剪藏插件界面这半（task-m73jf，设计页「网页栏自己的插件」剪藏做法 1「小窗」）：网页栏彩色那一排一颗绿色剪刀（高亮模式开着时下面一道短线），
 * 点开小窗（popup.tsx），设置整页七类十页（settings.tsx），快捷键 ⌥⌘S 打开小窗、⌥⌘P 打开配对的笔记、⌥⇧H 高亮模式（网页里接，preload/plugins/clip.ts）。
 * 原来地址栏的配对小标、「剪藏到…」小牌、引号「剪藏这一页」三颗收进了这个小窗；⇧⌘S、⌘S 照旧。
 * 主进程那半在 main/plugins/clip/，网页里那半在 preload/plugins/clip.ts。
 */
import { useEffect, useState } from 'react'
import { AiIcon } from '../../engine-logo'
import { normalizeClip } from '../../../shared/plugins/clip'
import { webHost, openPluginPopup, usePlugins, pluginInfo } from '../host'
import { ClipLogo } from '../logos'
import type { PluginStatus, RendererPlugin, WebPage } from '../types'
import { clipNow, clipThisPage, ID, onBox, openPairedNote, toggleHl } from './actions'
import { ClipBody, shortWhen, useClipped, useClipSettings } from './popup'
import { CLIP_KEYS } from './keys'
import { PAGES } from './settings'
import { openPaired } from '../../web-notes/flow'
import { t as tNow } from '../../../shared/i18n'
import './clip.css'

/** 主进程转来的：网页里框好了一块、网页里按了 ⌥⇧H；不在 React 里，开软件挂一次 */
let wired = false
function wire() {
  if (wired || typeof window === 'undefined' || !window.cnPlugins) return
  wired = true
  window.cnPlugins.on(ID, 'box', (p) => void onBox(p))
  window.cnPlugins.on(ID, 'key', (k) => k === 'hl' && toggleHl())
}

// 开软件就挂上（⌥⇧H 在网页里按、框选好了一块，小窗没开过也要接得到）
wire()

/** 小窗底下右边：开着 AI 摘要时写用的哪家 AI */
function ClipFoot() {
  const s = useClipSettings()
  const [label, setLabel] = useState('')
  useEffect(wire, [])
  useEffect(() => {
    if (s.ai) void window.cnPlugins.call<string>(ID, 'aiLabel').then(setLabel, () => undefined)
  }, [s.ai])
  if (!s.ai || !label) return null
  return (
    <>
      <AiIcon job="quick" size={14} />
      <span className="truncate">{label}</span>
    </>
  )
}

/** 竖排标签上的配对记号显示不显示（剪藏设置 › 配对，网页面板画记号时问） */
export function useClipMark(): boolean {
  usePlugins()
  return normalizeClip(pluginInfo(ID)?.settings).mark
}

export const clip: RendererPlugin = {
  id: ID,
  icon: 'quote',
  logo: ClipLogo,
  action: {
    // 高亮模式开着：图标下面一道强调色短线（选一段就剪进去，开着要看得见）
    useOn: () => useClipSettings().hl,
    // 设置里「点击图标」选了剪藏这一页（做法 2「一点就剪」）：直接剪，不开小窗
    click(page: WebPage | null) {
      wire()
      if (!page || clipNow().click !== 'page') return false
      void clipThisPage(page, document.querySelector(`.wactions [data-plugin="${ID}"]`))
      return true
    },
  },
  popup: {
    Body: (props) => {
      useEffect(wire, [])
      return <ClipBody {...props} />
    },
    useStatus(page): PluginStatus | null {
      const c = useClipped(page)
      if (!c) return null
      return { text: c.at ? tNow('已剪藏 · {at}', { at: shortWhen(c.at) }) : tNow('已剪藏'), tone: 'ok', onClick: () => openPaired(c.path) }
    },
    Foot: ClipFoot,
  },
  settingsPages: PAGES,
  keys: [
    { ...CLIP_KEYS.popup, name: '打开剪藏窗口', icon: 'quote', hint: '剪藏 · 右栏网页', run: () => (wire(), openPluginPopup(ID)) },
    { ...CLIP_KEYS.paired, name: '打开配对的笔记', icon: 'note', hint: '剪藏 · 这个网站配对的那篇', run: (page) => openPairedNote(page ?? webHost()?.page() ?? null) },
    { ...CLIP_KEYS.highlight, name: '高亮模式', fixed: true, icon: 'edit', hint: '剪藏 · 选中文字即剪藏到配对的笔记', run: () => toggleHl() },
  ],
}
