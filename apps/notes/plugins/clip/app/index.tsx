/**
 * 剪藏插件界面这半（task-m73jf，设计页「网页栏自己的插件」剪藏做法 1「小窗」）：网页栏彩色那一排一颗绿色剪刀（高亮模式开着时下面一道短线），
 * 点开小窗（popup.tsx），设置整页七类十页（settings.tsx），快捷键 ⌥⌘S 打开小窗、⌥⌘P 打开配对的笔记（默认键在 manifest.json）、⌥⇧H 高亮模式（网页里接，page/）。
 * 主进程那半在 main/，网页里那半在 page/；三半都只引 @cn/plugin-api（2026-12-12 照插件规范改，task-ubzwo）。
 */
import { type AppPlugin, defineApp, type PluginStatus, type WebPage } from '@cn/plugin-api/app'
import { useEffect, useState } from 'react'
import { ID } from '../shared'
import { openPairedNote, onBox, toggleHl } from './actions'
import { bind, clipNow, ctx, t, useClipSettings } from './ctx'
import { CLIP_KEYS } from './keys'
import { ClipLogo } from './logo'
import { ClipBody, shortWhen, useClipped } from './popup'
import { PAGES } from './settings'
import './clip.css'

/** 小窗底下右边：开着 AI 摘要时写用的哪家 AI */
function ClipFoot() {
  const s = useClipSettings()
  const [label, setLabel] = useState('')
  const { AiIcon } = ctx().ui
  useEffect(() => {
    if (s.ai) void ctx().call<string>('aiLabel').then(setLabel, () => undefined)
  }, [s.ai])
  if (!s.ai || !label) return null
  return (
    <>
      <AiIcon job="quick" size={14} />
      <span className="truncate">{label}</span>
    </>
  )
}

const plugin: AppPlugin = {
  id: ID,
  icon: 'quote',
  logo: ClipLogo,
  action: {
    // 高亮模式开着：图标下面一道强调色短线（选一段就剪进去，开着要看得见）
    useOn: () => useClipSettings().hl,
    // 设置里「点击图标」选了剪藏这一页（做法 2「一点就剪」）：直接剪，不开小窗
    click(page: WebPage | null) {
      if (!page || clipNow().click !== 'page') return false
      void ctx().clip.page(page, document.querySelector(`.wactions [data-plugin="${ID}"]`))
      return true
    },
  },
  popup: {
    Body: ClipBody,
    useStatus(page): PluginStatus | null {
      const c = useClipped(page)
      if (!c) return null
      return { text: c.at ? t('已剪藏 · {at}', { at: shortWhen(c.at) }) : t('已剪藏'), tone: 'ok', onClick: () => ctx().pairing.open(c.path) }
    },
    Foot: ClipFoot,
  },
  settingsPages: PAGES,
  // 默认键在 manifest.json 的 contributes.commands（软件照清单填进来）；⌥⇧H 网页里接，写死不能改
  keys: [
    {
      ...CLIP_KEYS.popup,
      name: '打开剪藏窗口',
      icon: 'quote',
      hint: '剪藏 · 右栏网页',
      run: () => {
        ctx().web.show()
        ctx().web.openPopup(ID)
      },
    },
    { ...CLIP_KEYS.paired, name: '打开配对的笔记', icon: 'note', hint: '剪藏 · 这个网站配对的那篇', run: (page) => openPairedNote(page ?? ctx().web.page()) },
    { ...CLIP_KEYS.highlight, name: '高亮模式', fixed: true, icon: 'edit', hint: '剪藏 · 选中文字即剪藏到配对的笔记', run: () => toggleHl() },
  ],
}

export const clipApp = defineApp({
  id: ID,
  activate(c) {
    bind(c)
    // 主进程转来的：网页里框好了一块、网页里按了 ⌥⇧H（小窗没开过也要接得到）
    c.on('box', (p) => void onBox(p))
    c.on('key', (k) => k === 'hl' && toggleHl())
    return plugin
  },
})
