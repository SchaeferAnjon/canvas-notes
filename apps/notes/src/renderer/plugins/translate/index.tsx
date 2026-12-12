/**
 * 「翻译」界面这半（网页文字的双语翻译，对标沉浸式翻译；task-0cdg7 从「视频和翻译」拆回单独一颗，视频那些在 renderer/plugins/video/）：
 * - 网页栏上一颗青绿图标：点了开小窗（popup.tsx，照 Fable 那份翻译设计 #pop：翻译对象、翻译成、对照 / 只看译文、翻译网页 ⌥A、译文样式、阅读视图、剪藏带译文、总是翻译这个网站）。
 * - 设置整页（pages.tsx，照 #setpages 十页）；⌘K 里的命令；「⋯」里「翻译网页 ⌥A」（menuItem）；没有能用的引擎时自己开小窗、⌥A 在界面里也管用（menu.tsx 的 TrWatch，框架的 background）。
 * 真正改网页的是 preload/plugins/translate.ts，这里只给它发命令；主进程那半在 main/plugins/translate/。翻译服务、目标语言和视频字幕翻译共用这一份设置。
 */
import type { TrPageState } from '../../../shared/plugins/translate'
import { pageStateOf, usePageState, webHost } from '../host'
import type { PluginSettingsGroup, RendererPlugin, WebPage } from '../types'
import { TranslateLogo } from '../logos'
import { PDF_NOTE, TrWatch } from './menu'
import { AboutPane, CachePane, DisplayPane, EnginePane, NotePane, PdfPane, PermPane, SelPane, TrGeneralPane, WebPane } from './pages'
import { TrFoot, TrPopup, useTrStatus } from './popup'
import { ID, settingsNow, toggleTranslate } from './shared'
import './translate.css'

/** 「翻译成…」「译文样式…」：打开「翻译」的小窗（里面就是语言、样式） */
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

/**
 * 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻）。general、engine 两个 id 别改：视频那颗字幕设置里「翻译成」「翻译服务」跳过来、
 * 底栏翻译状态的「翻译设置…」、小窗里没翻成时的「去设置」都按它们开
 */
const PAGES: PluginSettingsGroup[] = [
  {
    name: '通用',
    pages: [
      { id: 'general', name: '常规', icon: 'settings-gear', desc: '翻译成什么语言、快捷键', Body: TrGeneralPane },
      { id: 'display', name: '显示', icon: 'symbol-color', desc: '双语对照或只看译文、译文样式', Body: DisplayPane },
    ],
  },
  {
    name: '范围',
    pages: [
      { id: 'web', name: '网页', icon: 'globe', desc: '哪些网站自动翻译、剪藏时带不带译文', Body: WebPane },
      { id: 'note', name: '笔记', icon: 'file', desc: '在笔记里翻译一块或选中的一段', Body: NotePane },
      { id: 'pdf', name: 'PDF', icon: 'file-pdf', desc: '在 PDF 里选中一段后翻译', Body: PdfPane },
      { id: 'sel', name: '选中的文字', icon: 'list-flat', desc: '网页、HTML 里选中一段后翻译', Body: SelPane },
    ],
  },
  {
    name: '服务',
    pages: [
      { id: 'engine', name: '翻译服务', icon: 'cloud', desc: '用哪家 AI 翻译、测试；视频字幕也用这一家', Body: EnginePane },
      { id: 'cache', name: '缓存', icon: 'history', desc: '翻译过的段落保存在本机，同一段不再请求', Body: CachePane },
    ],
  },
  {
    name: '关于',
    pages: [
      { id: 'perm', name: '权限', icon: 'shield', desc: '这个插件能读什么、能改什么', Body: PermPane },
      { id: 'about', name: '关于', icon: 'info', desc: '版本、重置设置', Body: AboutPane },
    ],
  },
]

export const translate: RendererPlugin = {
  id: ID,
  icon: 'whole-word',
  logo: TranslateLogo,
  action: {
    // 亮着（图标下一道短线）：这一页开着双语
    useOn: (page) => !!usePageState<TrPageState>(page?.wcId, ID)?.on,
    click(page) {
      if (!page) return false
      // 浏览器自己的 PDF 查看器：网页翻译翻不了，点了不开小窗，说一句去哪翻
      // 网页报上来的状态晚 80 毫秒：刚打开、还没报时看网址认（.pdf 结尾）
      if (pageStateOf<TrPageState>(page.wcId, ID)?.pdf || /\.pdf($|[?#])/i.test(page.url)) {
        webHost()?.notice(PDF_NOTE)
        return true
      }
      return false
    },
    // 开着却没翻成（没有能用的、翻到一半失败）：角标一个红色感叹号，点开小窗看原因
    useBadge(page) {
      const st = usePageState<TrPageState>(page?.wcId, ID)
      return st?.on && (st.blocked || st.failed) ? { text: '!', label: '未翻译' } : null
    },
  },
  popup: {
    Body: TrPopup,
    useStatus: useTrStatus,
    Foot: TrFoot,
  },
  settingsPages: PAGES,
  // 「⋯」里「翻译网页 ⌥A」：点了开关这一页（视频页上网页和字幕一起翻）
  menuItem: { label: '翻译网页', keys: 'translate', run: toggleTranslate },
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
      { id: 'translate', home: 'web', name: on ? '显示原文' : '翻译网页', hint: on ? '右栏网页 · 移除译文' : '右栏网页', icon: 'whole-word', ...(on ? {} : { ai: 'translate' as const }), run },
      // 次一级的：⌘K 没打字时在「更多命令」里（task-xy89o）
      { id: 'translate-lang', home: 'more', name: '翻译成…', hint: '翻译 · 换语言', icon: 'whole-word', run: openMenu },
      { id: 'translate-style', home: 'more', name: '译文样式…', hint: '翻译 · 淡色、下划线、荧光笔、模糊自测…', icon: 'whole-word', run: openMenu },
      ...(on && settingsNow().style === 'blur' && settingsNow().display === 'below'
        ? [{ id: 'translate-reveal', home: 'more', name: '模糊自测：全部显示', hint: '翻译 · 模糊的译文全部显示', icon: 'whole-word' as const, run: () => page && webHost()?.command(page.wcId, ID, 'revealAll') }]
        : []),
    ]
  },
}
