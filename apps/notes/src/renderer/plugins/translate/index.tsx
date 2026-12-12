/**
 * 「视频和翻译」界面这半（task-m73jf，2026-12-11 用户定「视频和翻译合成一个插件」，设计页「网页栏自己的插件」#s-vt）：
 * - 网页栏上一颗靛蓝图标：视频页上点了直接显示 / 收起视频工具那一条（renderer/video/VideoStrip.tsx，tools.ts 管开着没有，图标下一道短线表示开着）；
 *   别的网页点了开小窗（popup.tsx：翻成什么、对照、翻译这一页 ⌥A、样式、总是翻译这个网站、剪藏时带上译文）。视频页的小窗从那一条右端的「⋯」开。
 * - 设置整页九页（pages.tsx）；⌘K 里的命令；「⋯」里「双语翻译 ⌥A」（menuItem）；没有能用的引擎时自己开小窗、⌥A 在界面里也管用（menu.tsx 的 TrWatch，框架的 background）。
 *   地址栏里原来的「ab ⌄」网页栏那条线拿掉了（task-xk3cn）。
 * 真正改网页的是 preload/plugins/translate.ts，这里只给它发命令；主进程那半在 main/plugins/translate/。id 照旧是 translate，开关和设置不用搬。
 */
import type { TrPageState } from '../../../shared/plugins/translate'
import { videoStateOf } from '../../video/store'
import { toggleTools, useToolsShown } from '../../video/tools'
import { useVideoState } from '../../video/store'
import { pageStateOf, usePageState, webHost } from '../host'
import type { PluginSettingsGroup, RendererPlugin, WebPage } from '../types'
import { VideoTranslateLogo } from '../logos'
import { PDF_NOTE, TrWatch } from './menu'
import { AboutPane, AskPane, EnginePane, KeysPane, MomentPane, ScopePane, SubsPane, ToolsPane, TrGeneralPane } from './pages'
import { useVtStatus, VtFoot, VtPopup } from './popup'
import { ID, settingsNow, toggleTranslate } from './shared'
import './translate.css'

/** 「翻成…」「译文样式…」：打开「视频和翻译」的小窗（里面就是语言、样式） */
function openMenu() {
  const h = webHost()
  const page = h?.page()
  if (!h || !page?.url) {
    h?.show()
    h?.notice('请先在右栏打开网页')
    return
  }
  h.show()
  h.openPopup(ID)
}

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
const PAGES: PluginSettingsGroup[] = [
  {
    name: '视频',
    pages: [
      { id: 'tools', name: '视频工具', icon: 'settings-gear', desc: '记下这一刻、框一块问、时间轴和时刻：点网页栏上的图标才出现', Body: ToolsPane },
      { id: 'subs', name: '字幕', icon: 'comment', desc: '视频页上的双语字幕；没有字幕的视频把声音转成文字', Body: SubsPane },
      { id: 'moment', name: '记下这一刻', icon: 'device-camera', desc: '把视频这一秒记进配对的笔记', Body: MomentPane },
      { id: 'ask', name: '框一块问', icon: 'screen-full', desc: '在画面上框一块问 AI，回答记进配对的笔记', Body: AskPane },
    ],
  },
  {
    name: '翻译',
    pages: [
      { id: 'general', name: '常规', icon: 'whole-word', desc: '网页、字幕、笔记、PDF 共用这一套', Body: TrGeneralPane },
      { id: 'scope', name: '范围', icon: 'layout', desc: '翻译出现在哪里', Body: ScopePane },
      { id: 'engine', name: '翻译服务', icon: 'sparkle', desc: '字幕和网页用同一家', Body: EnginePane },
    ],
  },
  {
    name: '关于',
    pages: [
      { id: 'keys', name: '快捷键', icon: 'record-keys', desc: '在 设置 › 快捷键 里也能改', Body: KeysPane },
      { id: 'about', name: '关于', icon: 'info', Body: AboutPane },
    ],
  },
]

/** 视频页：点图标直接开关视频工具，不开小窗 */
const isVideo = (page: WebPage | null) => !!page && !!videoStateOf(page.wcId)

export const translate: RendererPlugin = {
  id: ID,
  icon: 'whole-word',
  logo: VideoTranslateLogo,
  action: {
    // 亮着（图标下一道短线）：视频页上是视频工具开着，别的网页是开着双语
    useOn(page) {
      const video = !!useVideoState(page?.wcId)
      const tools = useToolsShown(page?.wcId)
      const tr = !!usePageState<TrPageState>(page?.wcId, ID)?.on
      return video ? tools : tr
    },
    click(page) {
      if (!page) return false
      // 浏览器自己的 PDF 查看器：网页翻译翻不了，点了不开小窗，说一句去哪翻
      // 网页报上来的状态晚 80 毫秒：刚打开、还没报时看网址认（.pdf 结尾）
      if (pageStateOf<TrPageState>(page.wcId, ID)?.pdf || /\.pdf($|[?#])/i.test(page.url)) {
        webHost()?.notice(PDF_NOTE)
        return true
      }
      if (!isVideo(page)) return false
      toggleTools(page.wcId)
      return true
    },
    // 开着却没翻成（没有能用的、翻到一半失败）：角标一个红色感叹号，点开小窗看原因
    useBadge(page) {
      const st = usePageState<TrPageState>(page?.wcId, ID)
      return st?.on && (st.blocked || st.failed) ? { text: '!', label: '没翻成' } : null
    },
  },
  popup: {
    Body: VtPopup,
    useStatus: useVtStatus,
    Foot: VtFoot,
  },
  settingsPages: PAGES,
  // 「⋯」里「双语翻译 ⌥A」：点了开关这一页（视频页上网页和字幕一起翻）
  menuItem: { label: '双语翻译', keys: 'translate', run: toggleTranslate },
  background: TrWatch,
  commands(page: WebPage | null) {
    const st = page ? pageStateOf<TrPageState>(page.wcId, ID) : undefined
    const on = !!st?.on
    const run = () => toggleTranslate(webHost()?.page() ?? null)
    // PDF 上不给（网页翻译翻不了 PDF）；范围里关了「网页」也不给
    if (st?.pdf || !settingsNow().scope.web) return []
    return [
      // 开翻译是交给翻译那家跑的：画它的标志；恢复原文、换语言、换样式不经 AI，照旧「ab」
      // ⌘K 没打字时在「网页」一组（DESIGN.v3 3.1）；键在命令表里（默认 ⌥A，设置 › 快捷键、⌘K 里能改）
      { id: 'translate', home: 'web', name: on ? '恢复原文' : '双语翻译', hint: on ? '右栏网页 · 移除译文' : '右栏网页', icon: 'whole-word', ...(on ? {} : { ai: 'translate' as const }), run },
      // 次一级的：⌘K 没打字时在「更多命令」里（task-xy89o）
      { id: 'translate-lang', home: 'more', name: '翻成…', hint: '双语翻译 · 换语言', icon: 'whole-word', run: openMenu },
      { id: 'translate-style', home: 'more', name: '译文样式…', hint: '双语翻译 · 淡色、下划线、荧光笔、模糊自测…', icon: 'whole-word', run: openMenu },
      ...(on && settingsNow().style === 'blur' && settingsNow().display === 'below'
        ? [{ id: 'translate-reveal', home: 'more', name: '模糊自测：全部显示', hint: '双语翻译 · 糊着的译文都显出来', icon: 'whole-word' as const, run: () => page && webHost()?.command(page.wcId, ID, 'revealAll') }]
        : []),
      // 视频页上：显示 / 隐藏视频工具（同 ⌥V、点网页栏上的图标）
      ...(page && isVideo(page) ? [{ id: 'video-tools', home: 'web', name: '显示 / 隐藏视频工具', hint: '视频页', icon: 'device-camera-video' as const, run: () => toggleTools(page.wcId) }] : []),
    ]
  },
}
