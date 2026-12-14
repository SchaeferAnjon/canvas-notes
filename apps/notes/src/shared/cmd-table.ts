/**
 * 命令表（task-spsmf「快捷键写了就能用、全部能自定义」）：软件里每一个能按键做的事一条，界面上写着的键都从这里取，不写死。
 * 每条：身份（id，记在库里 .canvas-notes/命令.json 的 keys 里）、名字、在哪儿能按（area）、默认的键、⌘K 里默认放哪组。
 *
 * - 能改的：在设置 › 快捷键、⌘K 里右键「设快捷键…」改；用户改过的存在 命令.json（shared/commands.ts 的 keys）。
 * - 速记的全局键存在本机设置（settings.general.quickKey，全局键是这台 Mac 的），看视频的 ⌥ 键存在 video/state.json：store 标着。
 * - fixed：系统和编辑的键（⌘C、⌘Z、↵、esc…）、视频的播放进退：只列出来，界面上写到它们也从这里取。
 * 纯数据和纯函数，主进程、界面、预加载都用；不依赖 Electron。
 */
import { keyProblem } from './cmd-keys'
import { t } from './i18n'
import type { BuiltinGroup } from './commands'

/**
 * 在哪儿能按：
 * system 在任何软件里（全局键）；app 软件开着时在哪都能按（文档、AI 输入框、白板里，网页有焦点时主进程转回来）；
 * editor 文档、卡片里打字时；palette ⌘K 开着时；page 网页里（网页自己的预加载接）；tree 目录树里；video 右栏开着视频时；
 * dream 焦点在梦游报告或中间的梦游对照里时（task-m552v：J / K 换条、⌘↵ 收下、⌘⌫ 丢掉，文档里 ⌘⌫ 照旧删到行首）。
 * mindmap 焦点在导图白板上、没在改主题的字时（task-wuv05，键照 XMind：Tab 子主题、↵ 同级、⌘↵ 父主题、⌥↑↓ 挪……）。
 * app 里的命令有的要看场合（放大缩小在白板、PDF 上，问这一页在 PDF 上）：场合不对时按了不做事。
 */
export type KeyArea = 'system' | 'app' | 'editor' | 'palette' | 'page' | 'tree' | 'video' | 'dream' | 'mindmap' | 'fixed'

export const AREA_NAME: Record<KeyArea, string> = {
  system: '全局',
  app: '应用内',
  editor: '文档里打字时',
  palette: '⌘K 里',
  page: '右栏网页里',
  tree: '左栏目录树里',
  video: '右栏开着视频时',
  dream: '梦游报告和对照里',
  mindmap: '导图里',
  fixed: '固定的键',
}

/** 设置 › 快捷键里分几段（照 Obsidian 每条一行，段只是好找） */
export type KeySection = 'global' | 'go' | 'new' | 'view' | 'ai' | 'web' | 'lib' | 'editor' | 'reading' | 'palette' | 'tree' | 'dream' | 'mindmap' | 'video' | 'fixed'

export const SECTION_NAME: Record<KeySection, string> = {
  global: '全局',
  go: '导航与栏目开关',
  new: '新建和导入',
  view: '看法和缩放',
  ai: 'AI',
  web: '网页',
  lib: '库和同步',
  editor: '文档里',
  reading: '读 PDF、HTML',
  palette: '⌘K 里',
  tree: '目录树里',
  dream: '梦游报告里',
  mindmap: '导图里',
  video: '视频',
  fixed: '固定的键',
}

export interface KeyDef {
  id: string
  name: string
  area: KeyArea
  section: KeySection
  /** 默认的键（第一个是写在提示上的那个） */
  keys?: readonly string[]
  /**
   * ⌘K 里默认在哪一组（不常用的在「更多命令」，没打字时点开那一行才列出来，task-xy89o）；
   * 没有 home 的不进 ⌘K：要看场合、只有按键才说得通的（放大缩小、问这一页、引用、文档里的格式键、⌘K 里自己的键、视频、梦游的键）
   */
  home?: Exclude<BuiltinGroup, 'pin' | 'recent'>
  /** 一句说明（设置里名字下面、⌘K 里名字后面） */
  hint?: string
  /** 改不了（系统、编辑的键，视频的播放进退） */
  fixed?: boolean
  /** 键不存在 命令.json：quick 本机设置的速记键，video 看视频的 ⌥ 键 */
  store?: 'quick' | 'video'
  /** 能用不带 ⌘ ⌃ 的 ⌥ 加字母（按的地方在输入框里就让给打字：双语翻译、视频的键） */
  alt?: boolean
  /** 默认就和这几条同一个键，是有意的：在它自己的地方先轮到它（选了字按 ⌘K 是加链接，别处是搜索） */
  shadows?: readonly string[]
  /** 网页有焦点时不转回来，留给系统菜单（放大缩小整个窗口） */
  noForward?: boolean
}

const T = (id: string, name: string, area: KeyArea, section: KeySection, more: Omit<KeyDef, 'id' | 'name' | 'area' | 'section'> = {}): KeyDef => ({ id, name, area, section, ...more })

/** 全部的命令。顺序就是设置 › 快捷键里一段里的顺序 */
export const KEYMAP: readonly KeyDef[] = [
  // ---- 在任何软件里
  T('quick-note', '速记', 'system', 'global', { keys: ['⌥⌘N'], store: 'quick', hint: '弹出小输入框，回车进收件箱' }),

  // ---- 去哪、开关栏目
  T('search', '搜索', 'app', 'go', { keys: ['⌘K', '⌘F'], hint: '搜索笔记、网址和命令' }),
  T('goto', '快速打开…', 'app', 'go', { keys: ['⌘O'], home: 'go', hint: '库里的笔记、PDF、HTML' }),
  T('home', '打开首页', 'app', 'go', { keys: ['⇧⌘H'], home: 'go' }),
  T('back', '后退', 'app', 'go', { keys: ['⌘['], home: 'more', hint: '返回上一个标签页' }),
  T('forward', '前进', 'app', 'go', { keys: ['⌘]'], home: 'more' }),
  T('toggle-left', '显示/隐藏左栏', 'app', 'go', { keys: ['⌘\\'], home: 'more' }),
  T('toggle-right', '显示/隐藏右栏', 'app', 'go', { keys: ['⌥⌘\\'], home: 'more' }),
  T('left-files', '左栏：文件', 'app', 'go', { keys: ['⇧⌘E'], home: 'more', hint: '按位置看，目录树' }),
  T('left-recent', '左栏：最近', 'app', 'go', { keys: ['⇧⌘R'], home: 'more', hint: '按时间看' }),
  T('left-desks', '左栏：书桌', 'app', 'go', { home: 'more', hint: '保存的整套布局：笔记、网页、阅读位置' }),
  T('left-trash', '左栏：最近删除', 'app', 'go', { home: 'more', hint: '30 天内删除的项目，可恢复到原文件夹' }),
  T('find-file', '搜索文件', 'app', 'go', { keys: ['⌥⌘F'], home: 'more', hint: '筛选文件树' }),
  // 「N 个标签」列表（2026-11-27「标签开多了」方案一）：⇧⌘A 同 Chrome 的「搜索标签页」
  T('tab-list', '打开的标签页', 'app', 'go', { keys: ['⇧⌘A'], home: 'more', hint: '标签页栏右端「N 个标签页」：搜索、按文件夹或最近查看排序、关闭' }),
  T('fold-center', '最大化当前栏 / 还原', 'app', 'go', { keys: ['⌃⌘\\'], home: 'more', hint: '最大化当前栏，再按或 Esc 还原' }),
  T('dream-report', '打开梦游报告', 'app', 'go', { keys: ['⇧⌘D'], home: 'go', hint: '左栏' }),
  T('growth', '生长', 'app', 'go', { home: 'go', hint: '左栏' }),
  T('inbox', '打开收件箱', 'app', 'go', { home: 'go' }),
  T('recent', '最近', 'app', 'go', { home: 'go', hint: '按时间查看全部笔记' }),
  T('archive', '归档', 'app', 'go', { home: 'go', hint: '长期未修改' }),
  T('open-web', '打开网页', 'app', 'go', { keys: ['⌥⌘W'], home: 'go', hint: '右栏' }),
  T('outline', '大纲', 'app', 'go', { keys: ['⌥⌘O'], home: 'more', hint: '右栏' }),
  T('related', '相关', 'app', 'go', { keys: ['⌥⌘R'], home: 'more', hint: '右栏：反向链接、梦游链接、相似笔记' }),
  T('notes', '读 PDF 时的笔记', 'app', 'go', { home: 'more', hint: '右栏' }),
  T('close', '关闭', 'app', 'go', { keys: ['⌘W'], home: 'more', hint: '关闭当前标签页，在右栏中则收起该格' }),
  T('rename', '重命名', 'app', 'go', { keys: ['F2'], home: 'more', hint: '当前这篇；目录树里是选着的那一行' }),

  // ---- 新建和导入
  T('new-note', '新建笔记', 'app', 'new', { keys: ['⌘N'], home: 'new' }),
  T('new-board', '新建白板', 'app', 'new', { keys: ['⇧⌘N'], home: 'new' }),
  T('new-folder', '新建文件夹', 'app', 'new', { home: 'new', hint: '左栏目录树里' }),
  T('capture', '拍照导图', 'app', 'new', { keys: ['⇧⌘C'], home: 'new', hint: '拍手写的导图，认成白板' }),
  // 白板手写转成文字（task-276m4）：开着白板时才在 ⌘K 里；整块白板还没转过的手写一块一张卡（空白处右键同一项）
  T('ink-text', '手写转成文字', 'app', 'new', { home: 'more', hint: '白板上还没转过的手写各转成一张文字卡片' }),
  T('new-course', '新建课程', 'app', 'new', { home: 'new', hint: '课程/新的课程，首页用课程模板' }),
  T('import', '导入笔记…', 'app', 'new', { home: 'new', hint: '备忘录或 Markdown 文件夹' }),
  T('save-desk', '存储为书桌…', 'app', 'new', { home: 'desks', hint: '保存当前标签页、网页和阅读位置' }),

  // ---- 看法和缩放
  T('toggle-view', '切换白板 / 文档', 'app', 'view', { keys: ['⌘E'], home: 'more', hint: '同一篇的两种看法' }),
  // 中间栏分屏：⌘\ 一族四个都有主了（左栏、右栏、网页占满、网页栏顶上），用 ⌃\；⌘1 / ⌘2 照 VS Code 换格
  T('split-center', '拆分 / 合并', 'app', 'view', { keys: ['⌃\\'], home: 'more', hint: '将中间的当前标签页复制到右侧；已拆分时合并为一格' }),
  T('pane-1', '到左边（上面）那一格', 'app', 'view', { keys: ['⌘1'], hint: '中间分成两格时' }),
  T('pane-2', '到右边（下面）那一格', 'app', 'view', { keys: ['⌘2'], hint: '中间分成两格时；没分时向右分屏' }),
  T('zoom-in', '放大', 'app', 'view', { keys: ['⌘=', '⇧⌘='], noForward: true, hint: '白板、PDF、网页；别处放大鼠标所在的那一栏' }),
  T('zoom-out', '缩小', 'app', 'view', { keys: ['⌘-'], noForward: true, hint: '白板、PDF、网页；别处缩小鼠标所在的那一栏' }),
  T('zoom-reset', '实际大小', 'app', 'view', { keys: ['⌘0'], noForward: true, hint: '白板 100%，PDF 适合宽度，网页和鼠标所在的那一栏 100%' }),
  T('zoom-fit', '适合窗口', 'app', 'view', { keys: ['⇧⌘1'], noForward: true, hint: '白板整体适合窗口，PDF 适合整页' }),
  T('board-inbox', '打开 / 收起收件箱', 'app', 'view', { keys: ['⇧⌘I'], hint: '白板上：右上角「收件箱」那个弹窗' }),
  // 在这一页里找（2026-11-22 用户定：⇧⌘F 在当前这一页里找，⌘F 照旧是全库搜索）：焦点在哪一栏就找哪一栏（renderer/find/find-hub.ts）
  T('find-in-page', '在此页中查找', 'app', 'view', { keys: ['⇧⌘F'], home: 'go', hint: '在文档、网页、PDF、白板、导图、AI 对话中查找；全库搜索 ⌘K / ⌘F' }),
  T('settings', '设置', 'app', 'view', { keys: ['⌘,'], home: 'app' }),
  T('keys-settings', '快捷键设置', 'app', 'view', { home: 'app', hint: '设置 › 快捷键' }),
  T('theme', '换主题…', 'app', 'view', { home: 'app', hint: '设置 · 外观' }),
  T('edit-home', '编辑首页', 'app', 'view', { home: 'app' }),

  // ---- AI
  T('ask-ai', '问 AI', 'app', 'ai', { keys: ['⌘J'], home: 'ai', hint: '带上选中的文字提问' }),
  T('ai-new-chat', '新对话', 'app', 'ai', { home: 'more', hint: 'AI 那一格换一段新的对话' }),
  T('quote', '引用进输入框', 'app', 'ai', { keys: ['⇧⌘L'], hint: '在 AI 回答中选中文字或在 PDF 上框选时' }),
  // 换了页面右栏留在原来那段对话（AI 对话绑页面方向 A，2026-11-24）：按它右栏换成中间那一页的 AI。
  // ⌘J 是开关 AI，⌥⌘J 没人用（系统、显示菜单里的「开发者工具」是 ⌥⌘I）
  T('ai-follow', '右栏切到这篇的 AI', 'app', 'ai', { keys: ['⌥⌘J'], hint: '切换页面后右栏仍为原对话时' }),
  T('tidy-inbox', '整理收件箱', 'app', 'ai', { home: 'ai', hint: '分到课程、周记、剪藏，确认后移动' }),
  T('sum-board', '总结这块白板', 'app', 'ai', { home: 'ai', hint: '写成几句话' }),
  T('article', '写成文章', 'app', 'ai', { home: 'ai', hint: '按白板写一篇草稿' }),
  T('dream-now', '立即梦游', 'app', 'ai', { home: 'ai', hint: '不等夜里，现在整理一遍' }),

  // ---- 读 PDF、HTML
  T('ask-page', '问这一页', 'app', 'reading', { keys: ['⌘↵'], hint: 'PDF 问这一页、HTML 问这一屏；框着一块、选着一段时是引用' }),
  // 出卡（task-tz7y3）：读 PDF 问过的 AI 改成卡、一张张过、送进 Anki；名字里带这份 PDF、这门课（card-commands.ts）
  T('cards-pdf', '出卡：这份 PDF 没送的', 'app', 'reading', { home: 'ai', hint: '将阅读 PDF 时的提问由 AI 生成卡片，逐张审阅后发送到 Anki' }),
  T('cards-course', '出卡：这门课没送的', 'app', 'reading', { home: 'ai', hint: '这门课各份 PDF 问过的' }),
  T('cards-settings', '设置 › 读 PDF › 出卡', 'app', 'reading', { home: 'app', hint: '送进 Anki 的那一组设置' }),

  // ---- 网页
  T('clip-page', '剪藏这一页', 'app', 'web', { keys: ['⇧⌘S'], home: 'web', hint: '将右栏网页整页另存为笔记，并在配对笔记末尾添加链接' }),
  T('pair-web', '和右栏这个网页配成一对…', 'app', 'web', { home: 'web', hint: '点开这篇，网页跟着开到读到的那段' }),
  T('web-new-tab', '新标签页', 'app', 'web', { keys: ['⌘T'], home: 'web', hint: '右栏网页' }),
  T('web-address', '地址栏', 'app', 'web', { keys: ['⌘L'], home: 'more', hint: '右栏网页开着时' }),
  T('web-reload', '重新载入网页', 'app', 'web', { keys: ['⌘R'], home: 'more', hint: '右栏网页、中间的 HTML' }),
  T('web-top-fold', '收起 / 展开网页栏顶上', 'app', 'web', { keys: ['⇧⌘\\'], home: 'more', hint: '右栏网页：标签页、地址和视频合成一行，再按展开' }),
  T('web-bookmarks-bar', '显示 / 收起书签栏', 'app', 'web', { keys: ['⇧⌘B'], home: 'more', hint: '右栏网页顶上那一行书签' }),
  T('translate', '翻译网页', 'app', 'web', { keys: ['⌥A'], alt: true, hint: '右栏网页，再按一次显示原文；在视频页，网页和字幕一起翻译' }),
  // 网页里选了字（task-6cxtc 小条统一）：引用 ⌘↵ 和读 PDF 框着时一个键；剪藏 ⌘S 和「剪藏这一页 ⇧⌘S」成一对（⌘S 在文档里是马上存盘，网页里按不到存盘）
  T('quote-selection', '引用选中的一段', 'page', 'web', { keys: ['⌘↵'], shadows: ['ask-page'], hint: '在网页中选中文字：作为材料插入 AI 输入框并聚焦' }),
  T('clip-selection', '剪藏选中的一段', 'page', 'web', { keys: ['⌘S'], hint: '在网页中选中文字：剪藏到配对笔记，未配对时先选择笔记' }),

  // ---- 库和同步
  T('history', '查看历史', 'app', 'lib', { keys: ['⌘Y'], home: 'lib', hint: '每次提交修改的文件' }),
  T('commit', '立即提交', 'app', 'lib', { home: 'lib' }),
  T('sync', '同步', 'app', 'lib', { home: 'lib', hint: '推到远程仓库' }),
  T('dup', '找重复', 'app', 'lib', { home: 'lib', hint: '库里内容差不多的' }),

  // ---- 文档里
  T('bold', '加粗', 'editor', 'editor', { keys: ['⌘B'] }),
  T('italic', '斜体', 'editor', 'editor', { keys: ['⌘I'] }),
  T('highlight', '高亮', 'editor', 'editor', { keys: ['⇧⌘M'], hint: '选中的字；在高亮里是取消' }),
  T('add-link', '加链接', 'editor', 'editor', { keys: ['⌘K'], shadows: ['search'], hint: '选中文字时；未选中时 ⌘K 仍为搜索' }),
  T('dup-block', '复制这一块', 'editor', 'editor', { keys: ['⌘D'] }),
  // 待办写时间（task-pd289）：文档、白板卡里光标在一行待办上，待办首页、左栏「待办」里选着一条时，弹定日子和时间的选择器。
  // ⌘D 是「复制这一块」、⇧⌘D 是梦游报告、⌥⌘D 是系统的「隐藏程序坞」、⌃⌘D 是系统的查词典：用 ⌥⌘T（T 是 time）
  T('todo-when', '设置日期和时间…', 'app', 'editor', { keys: ['⌥⌘T'], hint: '待办这一行：小月历、时间、提醒、重复；在文档中输入 @ 也可以' }),
  T('block-up', '这一块上移', 'editor', 'editor', { keys: ['⌥⇧↑'] }),
  T('block-down', '这一块下移', 'editor', 'editor', { keys: ['⌥⇧↓'] }),
  T('save-now', '立即保存', 'editor', 'editor', { keys: ['⌘S'], hint: '自动保存' }),
  // Tab / ⇧Tab（task-busas）：列表进一级、退一级；剪进来的一段后面按 Tab 写「我的评价」，空着的评价里按 ⇧Tab 撤掉；代码块里插、删缩进
  T('indent', '缩进 / 写评价', 'editor', 'editor', { keys: ['⇥'], hint: '列表缩进一级；刚剪藏的一段后按此键写「我的评价」' }),
  T('outdent', '退一级缩进', 'editor', 'editor', { keys: ['⇧⇥'], hint: '列表退一级；空着的「我的评价」里按是撤掉' }),

  // ---- ⌘K 里
  T('pal-pin', '置顶 / 取消置顶', 'palette', 'palette', { keys: ['⌘P'] }),
  T('pal-hide', '藏起', 'palette', 'palette', { keys: ['⌘⌫'] }),
  T('pal-menu', '这一条能做什么', 'palette', 'palette', { keys: ['⌘.'] }),
  T('pal-web', '在右栏网页里搜', 'palette', 'palette', { keys: ['⌘↵'], shadows: ['ask-page'] }),
  T('pal-claude', '询问 Claude', 'palette', 'palette', { keys: ['⌥↵'], alt: true }),

  // ---- 目录树里
  T('tree-trash', '移到废纸篓', 'tree', 'tree', { keys: ['⌘⌫'], hint: '选着的几个' }),

  // ---- 梦游报告里（task-m552v）：焦点在左栏梦游报告或中间的梦游对照里时才算
  T('dream-next', '梦游：下一条', 'dream', 'dream', { keys: ['J'] }),
  T('dream-prev', '梦游：上一条', 'dream', 'dream', { keys: ['K'] }),
  T('dream-take', '梦游：收下这条', 'dream', 'dream', { keys: ['⌘↵'], shadows: ['ask-page'], hint: '一次提交进 main，可撤销' }),
  T('dream-drop', '梦游：丢掉这条', 'dream', 'dream', { keys: ['⌘⌫'], hint: '这条不进 main' }),

  // ---- 导图里（task-wuv05 第一批，键照 XMind）：焦点在导图白板上、没在改主题的字时才算；右键菜单、加号上写的键也从这里取
  T('mm-child', '导图：加子主题', 'mindmap', 'mindmap', { keys: ['⇥'] }),
  T('mm-after', '导图：在后面加同级', 'mindmap', 'mindmap', { keys: ['↵'], hint: '中心上是加子主题' }),
  T('mm-before', '导图：在前面加同级', 'mindmap', 'mindmap', { keys: ['⇧↵'] }),
  T('mm-parent', '导图：加父主题', 'mindmap', 'mindmap', { keys: ['⌘↵'], shadows: ['ask-page'], hint: '把这一个套进新主题里' }),
  T('mm-up', '导图：上移', 'mindmap', 'mindmap', { keys: ['⌥↑'], hint: '在同一层里' }),
  T('mm-down', '导图：下移', 'mindmap', 'mindmap', { keys: ['⌥↓'], hint: '在同一层里' }),
  T('mm-fold', '导图：收起 / 展开这一枝', 'mindmap', 'mindmap', { keys: ['Space'], hint: '重新打开后保持收起' }),
  T('mm-fold-all', '导图：收起到第一层', 'mindmap', 'mindmap', { keys: ['⇧⌘/'], home: 'app', hint: '都收着时再按是全部展开' }),
  T('mm-unfold-all', '导图：全部展开', 'mindmap', 'mindmap', { home: 'app' }),
  T('mm-focus', '导图：只看这一枝', 'mindmap', 'mindmap', { keys: ['⌥↵'], hint: 'esc 回到整张，不写进文件' }),
  T('mm-edit', '导图：改字', 'mindmap', 'mindmap', { keys: ['F2'], shadows: ['rename'], hint: '双击也行' }),
  T('mm-del', '导图：删除此分支', 'mindmap', 'mindmap', { keys: ['⌫', '⌦'] }),
  T('mm-del-one', '导图：仅删除此项', 'mindmap', 'mindmap', { keys: ['⌘⌫'], hint: '下面的往上提' }),
  // 第二批（键照 XMind）：焦点在导图上时让给导图，别处照旧是新建白板、书签栏、左栏最近
  T('mm-note', '导图：加备注 / 改备注', 'mindmap', 'mindmap', { keys: ['⇧⌘N'], shadows: ['new-board'], hint: '写在主题下面，缩进的一段' }),
  T('mm-frame', '导图：加外框', 'mindmap', 'mindmap', { keys: ['⇧⌘B'], shadows: ['web-bookmarks-bar'], hint: '框住选中的几个' }),
  T('mm-rel', '导图：连一条联系线', 'mindmap', 'mindmap', { keys: ['⇧⌘R'], shadows: ['left-recent'], hint: '选两个；选一个再点另一个也行' }),
  T('mm-export', '导出导图…', 'mindmap', 'mindmap', { home: 'new', hint: '图片、SVG、PDF、OPML 大纲' }),

  // ---- 看视频（右栏开着 YouTube、B 站）：只能用 ⌥ 加字母，网站自己的键都不带 ⌥
  T('video-tools', '显示 / 隐藏视频条', 'video', 'video', { keys: ['⌥V'], fixed: true }),
  T('video-moment', '记下这一刻', 'video', 'video', { keys: ['⌥S'], store: 'video', alt: true }),
  T('video-ask', '框一块问', 'video', 'video', { keys: ['⌥D'], store: 'video', alt: true }),
  T('video-toggle', '播放 / 暂停', 'video', 'video', { keys: ['⌥K'], fixed: true }),
  T('video-back', '退 5 秒', 'video', 'video', { keys: ['⌥J'], fixed: true }),
  T('video-fwd', '进 5 秒', 'video', 'video', { keys: ['⌥L'], fixed: true }),

  // ---- 固定的：系统和编辑的键（界面上写到它们时从这里取）
  T('undo', '撤销', 'fixed', 'fixed', { keys: ['⌘Z'], fixed: true }),
  T('redo', '重做', 'fixed', 'fixed', { keys: ['⇧⌘Z'], fixed: true }),
  T('cut', '剪切', 'fixed', 'fixed', { keys: ['⌘X'], fixed: true }),
  T('copy', '拷贝', 'fixed', 'fixed', { keys: ['⌘C'], fixed: true }),
  T('paste', '粘贴', 'fixed', 'fixed', { keys: ['⌘V'], fixed: true }),
  T('select-all', '全选', 'fixed', 'fixed', { keys: ['⌘A'], fixed: true }),
  T('enter', '回车', 'fixed', 'fixed', { keys: ['↵'], fixed: true }),
  T('newline', '换行', 'fixed', 'fixed', { keys: ['⇧↵'], fixed: true }),
  T('submit', '多行框里提交', 'fixed', 'fixed', { keys: ['⌘↵'], fixed: true }),
  T('escape', '取消、收起', 'fixed', 'fixed', { keys: ['esc'], fixed: true }),
  T('up-down', '上下选', 'fixed', 'fixed', { keys: ['↑↓'], fixed: true }),
  T('delete', '删除所选项', 'fixed', 'fixed', { keys: ['⌫'], fixed: true }),
  T('cmd-click', '⌘ 点', 'fixed', 'fixed', { keys: ['⌘点'], fixed: true, hint: '链接在右栏打开' }),
  T('cmd-shift-click', '⇧⌘ 点', 'fixed', 'fixed', { keys: ['⇧⌘点'], fixed: true, hint: '链接开在后面的新标签页' }),
  T('cmd-alt-click', '⌥⌘ 点', 'fixed', 'fixed', { keys: ['⌥⌘点'], fixed: true, hint: '链接在中间栏打开' }),
  T('cmd-drag', '按住 ⌘ 拖', 'fixed', 'fixed', { keys: ['按住 ⌘ 拖'], fixed: true, hint: '框一块' }),
]

const BY_ID = new Map(KEYMAP.map((d) => [d.id, d]))
export const keyDef = (id: string): KeyDef | undefined => BY_ID.get(id)
export const defaultKeysOf = (id: string): readonly string[] => BY_ID.get(id)?.keys ?? []

/** 能改键的（不算固定的） */
export const isRebindable = (d: KeyDef) => !d.fixed && d.area !== 'fixed'

/** 打字时同时只会在一处的地方：这几处之间同一个键不打架（编辑器里和 ⌘K 里不会同时有焦点） */
const FOCUS: ReadonlySet<KeyArea> = new Set(['editor', 'palette', 'page', 'tree', 'dream', 'mindmap'])

/** 两处会不会同时能按（会就不能用同一个键） */
export function areasOverlap(a: KeyArea, b: KeyArea): boolean {
  if (a === 'fixed' || b === 'fixed') return false
  if (FOCUS.has(a) && FOCUS.has(b)) return a === b
  return true
}

const shadowPair = (a: KeyDef, b: KeyDef) => !!(a.shadows?.includes(b.id) || b.shadows?.includes(a.id))

/** 命令表以外的命令（插件的、自己加的）当成「软件里」的 */
const defOrApp = (id: string): KeyDef => keyDef(id) ?? { id, name: id, area: 'app', section: 'go' }

/**
 * 导图里有意让同一个键的（⌘↵、F2、⇧⌘N、⇧⌘B、⇧⌘R，焦点在导图上先轮到导图）：它自己默认的那个键，「软件里」哪一条用着都不撞——
 * 别处对调、换键把这个键换给了另一条（新建笔记拿了 ⇧⌘N），导图里的不跟着被清掉
 */
const keyShadow = (a: KeyDef, b: KeyDef, combo?: string) => !!combo && a.area === 'mindmap' && b.area === 'app' && !!a.shadows?.length && !!a.keys?.includes(combo)

/** 这两条能不能用同一个键（combo：说的是哪个键）：不会同时能按，或者本来就有意同键（加链接和搜索） */
export function canShare(a: string, b: string, combo?: string): boolean {
  const A = defOrApp(a)
  const B = defOrApp(b)
  return !areasOverlap(A.area, B.area) || shadowPair(A, B) || keyShadow(A, B, combo) || keyShadow(B, A, combo)
}

/**
 * 这个键现在归谁（撞了谁）：同一处能按、用着这个键的另一条命令；有意同键的（加链接和搜索）不算。
 * keysOf：一条命令现在的键（设过的、默认的、存在别处的）；extra：命令表以外的（插件的、自己加的，都在「软件里」）
 */
export function clashOf(id: string, combo: string, keysOf: (id: string) => readonly string[], extra: readonly { id: string; name: string }[] = []): { id: string; name: string } | null {
  const me = defOrApp(id)
  for (const d of KEYMAP) {
    if (d.id === id || !isRebindable(d) || canShare(id, d.id, combo)) continue
    if (keysOf(d.id).includes(combo)) return { id: d.id, name: d.name }
  }
  // 命令表以外的（插件的、自己加的）都在「软件里」
  if (areasOverlap(me.area, 'app')) for (const x of extra) if (x.id !== id && keysOf(x.id).includes(combo)) return x
  return null
}

/** 哪条命令默认用着的键：编辑时要用的键（⌘↵、⌘⌫、⌥⇧↑ 这些）只有命令表里本来就这么用的才给 */
const DEFAULT_COMBOS: ReadonlySet<string> = new Set(KEYMAP.filter(isRebindable).flatMap((d) => d.keys ?? []))
/** 不带 ⌘ ⌃ ⌥ 的编辑键（⇥、↵、⌫、空格）只给本来就这么用的那一处（文档里的 Tab，导图里的回车、空格……） */
const areaDefaults = (area: KeyArea | undefined) => new Set(KEYMAP.filter((d) => d.area === area && isRebindable(d)).flatMap((d) => d.keys ?? []))
/** 只在不打字的地方按的（焦点在那儿、不在输入框里才认）：单个字母也行 */
const BARE: ReadonlySet<KeyArea> = new Set(['dream', 'mindmap'])

/** 这个键能不能给这条命令；不能的说为什么（设快捷键时那一句） */
export function keyProblemFor(id: string, combo: string): string | null {
  const d = keyDef(id)
  if (d?.store === 'video') {
    if (!/^⌥[A-Z0-9]$/.test(combo)) return t('视频快捷键只能使用 ⌥ + 字母或数字：网站自身的快捷键不含 ⌥，不会冲突')
    const fixed = KEYMAP.find((x) => x.area === 'video' && x.fixed && x.keys?.includes(combo))
    if (fixed) return t('{key} 是「{name}」，换一个', { key: combo, name: t(fixed.name) })
    return null
  }
  // 不带 ⌘ ⌃ ⌥ 的编辑键（⇥ ⇧⇥、导图里的 ↵ 空格 ⌫）只给本来就这么用的那一处：别处按了会抢走打字、或者根本收不到
  if (/[⌘⌃⌥]/.test(combo) ? DEFAULT_COMBOS.has(combo) : areaDefaults(d?.area).has(combo)) return null
  // 梦游报告和对照里、导图里（焦点在那儿、不在输入框里才认）：J / K 这种单个字母不会在打字时按到
  const p = keyProblem(combo, !!d && BARE.has(d.area))
  if (p && d?.alt && /^⌥[A-Z0-9]$/.test(combo)) return null
  // 自己的命令放上选中小条的（task-26nz7）：⌥ 加字母也行，小条出来时（网页、PDF 里选着字）才认，打字时按不到
  if (p && !d && /^own-/.test(id) && /^⌥⇧?[A-Z0-9]$/.test(combo)) return null
  return p
}
