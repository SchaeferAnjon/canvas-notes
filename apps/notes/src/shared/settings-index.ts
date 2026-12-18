/**
 * 设置的分页和每一项（2026-11-21 用户选方向 A「分组侧栏」，task-f7rib）：侧栏 5 段 16 页（2026-11-23 加了「软件家族」，task-59o3v）、侧栏顶上的搜索、
 * 从用的地方跳过来（翻到那页、那一行闪 1.6 秒）都从这一张表出。外观、首页、梦游、插件这几页照现在的样子画，
 * 表里只记它们能被搜到、能跳到的那几块（页面里同名的 data-row）。
 * 搜索：名字、说明、组名、页名、别的叫法（kw）都算，几个词用空格隔开时每个都要打中；名字里有的排前面。纯数据和纯函数。
 */
import { searchItems } from '@cn/design/settings-search'

export type SettingsPageId = 'general' | 'look' | 'home' | 'editor' | 'files' | 'pdf' | 'web' | 'ai' | 'personal' | 'mcp' | 'dream' | 'auto' | 'selbar' | 'replies' | 'vault' | 'git' | 'privacy' | 'family' | 'plugins' | 'chrome' | 'keys' | 'advanced'

export interface SettingsPageInfo {
  id: SettingsPageId
  name: string
  /** Codicon 的名字；AI 页画 AI 对话那一家的标志（界面那边换） */
  icon: string
  /** 侧栏的段 */
  sec: string
  /** 页头那一句：这页管什么 */
  desc: string
}

export interface SettingsItem {
  id: string
  pg: SettingsPageId
  /** 页里的组名 */
  grp: string
  label: string
  desc?: string
  /** 别的叫法（搜索用） */
  kw?: string
  /** 在那一页里再点一下才到的子页（设置 › 自动化里点「周记」、设置 › 个性化里点「管理」）：搜到这一项、从别处跳过来时先进这一页 */
  sub?: 'weekly' | 'memory'
}

export const SETTINGS_SECTIONS = ['常用', '写和读', 'AI', '库和同步', '其他'] as const

export const SETTINGS_PAGES: SettingsPageInfo[] = [
  { id: 'general', name: '一般', icon: 'settings-gear', sec: '常用', desc: '打开、速记、辅助功能、更新' },
  { id: 'look', name: '外观', icon: 'symbol-color', sec: '常用', desc: '主题、界面风格、窗口背景、首页样式、右侧图标栏' },
  { id: 'home', name: '首页', icon: 'home', sec: '常用', desc: '首页样式、封面、组件' },
  { id: 'editor', name: '文档和白板', icon: 'edit', sec: '写和读', desc: '文档、白板、搜索' },
  { id: 'files', name: '文件和附件', icon: 'files', sec: '写和读', desc: '新笔记位置、左栏、附件、删除和归档' },
  { id: 'pdf', name: '读 PDF', icon: 'file-pdf', sec: '写和读', desc: '阅读 PDF 和提问' },
  { id: 'web', name: '网页和视频', icon: 'globe', sec: '写和读', desc: '网页、下载、视频字幕' },
  { id: 'ai', name: 'AI', icon: 'comment-discussion', sec: 'AI', desc: 'AI 引擎和权限' },
  // 个性化（task-9pkxa 方向 A）：自定义指令、软件自带的提示词、记忆、文件夹指令一页管齐，都存在库里
  { id: 'personal', name: '个性化', icon: 'account', sec: 'AI', desc: '自定义指令、提示词和记忆' },
  // 对外接口（task-av5t8，方案 46-对外开放MCP）：这台 Mac 上别的 AI 经 MCP 连进来
  { id: 'mcp', name: '对外接口', icon: 'arrow-swap', sec: 'AI', desc: '允许本机其他 AI 读取笔记、管理待办和日程' },
  { id: 'dream', name: '梦游', icon: 'wand', sec: 'AI', desc: '空闲时整理库' },
  { id: 'auto', name: '自动化', icon: 'symbol-event', sec: 'AI', desc: '定时或按条件运行的规则' },
  // 选中小条（task-26nz7）：网页、PDF、HTML 里选了字弹出的那一条
  { id: 'selbar', name: '选中工具栏', icon: 'list-selection', sec: 'AI', desc: '选中文字时弹出的工具栏' },
  // 回答下面那排（task-eavzx）：左边功能按钮固定，右边快捷回复能自定义
  { id: 'replies', name: '回答工具栏', icon: 'reply', sec: 'AI', desc: '回答工具栏：左侧功能按钮固定；右侧快捷回复（点击后发送预设内容）可添加、重命名、编辑内容、排序、删除' },
  { id: 'vault', name: '库', icon: 'library', sec: '库和同步', desc: '当前库、导入、同步来源' },
  { id: 'git', name: 'Git 和同步', icon: 'git-branch', sec: '库和同步', desc: '提交、同步到远程、备份' },
  { id: 'privacy', name: '隐私和联网', icon: 'shield', sec: '库和同步', desc: '联网时机和地址' },
  { id: 'family', name: '软件家族', icon: 'multiple-windows', sec: '其他', desc: '同一开发者的应用；已安装的可互相连接' },
  { id: 'plugins', name: '插件', icon: 'extensions', sec: '其他', desc: '插件放在哪、画布笔记自带插件的开关和设置' },
  // 官方 Chrome 扩展程序（task-katl3）：装进 Chrome，在 Chrome 里剪藏、划线、记下视频时刻，保存到这个库
  { id: 'chrome', name: 'Chrome 扩展程序', icon: 'browser', sec: '其他', desc: '在 Chrome 中剪藏网页、划线、记下视频时刻，保存到这个库' },
  { id: 'keys', name: '快捷键', icon: 'record-keys', sec: '其他', desc: '点击按键即可修改，冲突时提示' },
  { id: 'advanced', name: '高级', icon: 'tools', sec: '其他', desc: '故障排除' },
]

export const SETTINGS_ITEMS: SettingsItem[] = [
  // ---------- 一般 ----------
  // 语言（task-zojmg）：英文、中文都搜得到；⌘K 里打「语言」「language」也能跳到这一行
  { id: 'lang', pg: 'general', grp: '语言', label: '界面语言', desc: '菜单、按钮和提示的语言，修改后立即生效；笔记、文件夹名和 AI 已写入的回答不变', kw: '语言 界面语言 language English 英文 中文 简体中文 跟随系统' },
  { id: 'reopen', pg: 'general', grp: '启动和窗口', label: '启动时恢复上次的窗口', desc: '上次的库、打开的标签页、右栏网页', kw: '恢复 标签 上次 启动' },
  { id: 'tray', pg: 'general', grp: '启动和窗口', label: '菜单栏图标', desc: '在菜单栏显示速记图标', kw: '菜单栏 托盘 图标 状态栏' },
  { id: 'quickKey', pg: 'general', grp: '速记', label: '速记快捷键', desc: '全局快捷键，↵ 保存到收件箱', kw: '速记 快捷键 全局 收件箱 捕捉' },
  { id: 'quickSrc', pg: 'general', grp: '速记', label: '选中文字时带上来源', desc: '记录选中文字所在的 App 和网页', kw: '速记 来源' },
  { id: 'a11y', pg: 'general', grp: '辅助功能', label: '辅助功能支持', desc: '供旁白（VoiceOver）等应用读取界面；关闭后 AI 回答时更省 CPU', kw: '辅助功能 无障碍 旁白 VoiceOver 读屏 屏幕阅读器 accessibility 卡顿 CPU' },
  { id: 'autoUpdate', pg: 'general', grp: '更新', label: '自动检查更新', desc: '打开 30 秒后检查一次，之后每 6 小时检查；下载完成后底栏右端显示「重启更新」', kw: '更新 升级 版本 新版本' },
  { id: 'checkNow', pg: 'general', grp: '更新', label: '检查更新', desc: '现在的版本，上次检查的时间', kw: '更新 版本 检查' },
  // ---------- 外观（照现在的页） ----------
  { id: 'skin', pg: 'look', grp: '主题', label: '主题', desc: '十套，浅色深色各五；能导入 VS Code 主题', kw: '主题 颜色 配色 皮肤 深色 浅色' },
  { id: 'importTheme', pg: 'look', grp: '主题', label: '导入 VS Code 主题', desc: '支持 .json、.vsix', kw: 'VS Code 主题 导入 json vsix' },
  { id: 'follow', pg: 'look', grp: '主题', label: '跟随系统外观', desc: '白天用一套，夜里用一套', kw: '深色 夜间 暗色 跟随系统' },
  { id: 'frame', pg: 'look', grp: '界面风格', label: '界面风格', desc: 'A 照 VS Code，平的；B 浮岛书桌，背景图铺满', kw: '风格 布局 VS Code 浮岛' },
  { id: 'winbg', pg: 'look', grp: '窗口背景', label: '窗口背景', desc: '主题渐变、纯色、照片或自己选的图；A、B 两种风格都能配', kw: '背景 壁纸 图片 渐变 纯色' },
  { id: 'wallMove', pg: 'look', grp: '窗口背景', label: '慢慢动', desc: '主题渐变色块缓慢移动；窗口在后台或系统开启减弱动态效果时静止', kw: '渐变 动 动画 速度 快慢' },
  { id: 'wallMix', pg: 'look', grp: '窗口背景', label: '浓淡', desc: '主题渐变的颜色：淡、标准、浓', kw: '渐变 浓淡 浓度 颜色 深浅' },
  { id: 'glass', pg: 'look', grp: '窗口背景', label: '面板透明度', desc: '有窗口背景时左栏、中间、右栏透多少', kw: '透明 半透明 磨砂 玻璃 不透明 面板' },
  { id: 'rightBar', pg: 'look', grp: '右侧图标栏', label: '右侧图标栏', desc: '显示、隐藏和排序；也可右键图标栏修改', kw: '图标栏 右栏 活动栏 隐藏 顺序 排序 大纲 相关 历史 记录 自动化' },
  // ---------- 首页（照现在的页） ----------
  { id: 'homeStyle', pg: 'home', grp: '首页样式', label: '首页样式', desc: 'A 封面长图加组件；B 整页背景加玻璃组件', kw: '首页 样式 封面' },
  { id: 'homeWinBg', pg: 'home', grp: '首页样式', label: '整页背景用窗口背景那张图', desc: '只在样式 B 里有用', kw: '首页 背景' },
  { id: 'cover', pg: 'home', grp: '封面', label: '封面', desc: '存储在库中，纳入 Git；首页上「编辑首页」改的也是它', kw: '封面 图片 首页' },
  { id: 'widgets', pg: 'home', grp: '组件', label: '组件', desc: '关闭的组件收进首页底部的抽屉', kw: '组件 小组件 首页' },
  // ---------- 文档和白板 ----------
  { id: 'font', pg: 'editor', grp: '文字', label: '正文字体', desc: '正文字体，标题和代码另设', kw: '字体 font 宋体 苹方' },
  { id: 'size', pg: 'editor', grp: '文字', label: '字号', desc: '正文字号，立即生效', kw: '字号 大小 字体大小 放大' },
  { id: 'lineh', pg: 'editor', grp: '文字', label: '行距', desc: '', kw: '行距 行高 间距' },
  { id: 'width', pg: 'editor', grp: '文字', label: '版心宽', desc: '单篇设置「⋯ › 宽版」时以单篇为准', kw: '版心 宽度 宽版 行宽' },
  { id: 'newView', pg: 'editor', grp: '编辑', label: '新笔记默认视图', desc: '同一个 Markdown 文件，可随时切换', kw: '默认 看法 白板 文档 新建' },
  { id: 'spell', pg: 'editor', grp: '编辑', label: '拼写检查', desc: '仅检查英文', kw: '拼写 错别字 spell' },
  { id: 'boardShrink', pg: 'editor', grp: '白板', label: '右栏打开时缩小白板', desc: '缩放到 80%', kw: '白板 缩放 右栏' },
  { id: 'boardDots', pg: 'editor', grp: '白板', label: '点阵背景', desc: '', kw: '白板 点阵 网格 背景' },
  { id: 'fadeSecs', pg: 'editor', grp: '白板', label: '消失笔停留时间', desc: '笔迹淡出前的停留时间，不写入文件', kw: '白板 消失笔 激光笔 讲解 演示 淡出' },
  { id: 'semantic', pg: 'editor', grp: '搜索', label: '语义搜索', desc: '本机小模型在后台建立索引，搜索「冰岛的冬天」也能找到「雷克雅未克一月」；不联网', kw: '搜索 意思 语义 索引' },
  // ---------- 文件和附件 ----------
  // 剪藏去处 2026-11-25：代码里只管 ⌘N 和新建白板（剪藏的去处在网页地址栏小牌里选，速记进收件箱），说明照实写
  { id: 'newWhere', pg: 'files', grp: '新建', label: '新笔记位置', desc: '用于 {k:new-note} 和新建白板', kw: '新建 新笔记 位置 收件箱 默认文件夹' },
  // 左栏（task-wniqx）：预设的分类能关；收件箱一直在；自己放到左边的文件夹几个
  { id: 'leftPresets', pg: 'files', grp: '左栏', label: '使用预设分类', desc: '课程、阅读、剪藏、周记、写作、项目、生活：图标栏一格一个，树里分两组。关闭后按普通文件夹显示，内容不变', kw: '分类 预设 左栏 图标栏 关掉 分组 课程 阅读 剪藏 周记 写作 项目 生活' },
  { id: 'leftInbox', pg: 'files', grp: '左栏', label: '收件箱', desc: '始终保留：{k:new-note}、速记、剪藏的默认位置', kw: '收件箱 左栏 分类' },
  { id: 'leftOwn', pg: 'files', grp: '左栏', label: '图标栏中的文件夹', desc: '右键文件夹「添加到图标栏」或拖到图标栏', kw: '放到左边 图标栏 文件夹 拖 左栏' },
  { id: 'attach', pg: 'files', grp: '附件', label: '附件位置', desc: '附件/<笔记路径>/ · 随笔记重命名和移动，不可更改', kw: '附件 图片 截图 文件夹 assets' },
  { id: 'showTodo', pg: 'files', grp: '待办', label: '文件树里显示待办', desc: '在文件树、文件列表和「最近」中显示「待办」笔记', kw: '待办 任务 文件树 最近 隐藏 显示' },
  { id: 'delAsk', pg: 'files', grp: '删除', label: '删除笔记前确认', desc: '删除的笔记移到废纸篓，Git 历史中保留', kw: '删除 确认 废纸篓' },
  { id: 'delImgs', pg: 'files', grp: '删除', label: '同时删除笔记中的图片', desc: '删除确认框中此项的默认值', kw: '删除 图片 附件' },
  { id: 'archive', pg: 'files', grp: '归档', label: '自动归档时间', desc: '移入左栏「归档」，文件不移动，置顶的除外', kw: '归档 旧笔记 左栏' },
  // ---------- 读PDF ----------
  { id: 'pdfZoom', pg: 'pdf', grp: '打开时', label: '新打开的 PDF 缩放', desc: '首次打开时的设置，之后记住每份的位置和缩放', kw: 'PDF 缩放 大小 页面' },
  { id: 'pdfAi', pg: 'pdf', grp: '打开时', label: '打开 PDF 时显示 AI', desc: '关闭时，框选后点「询问 AI」打开', kw: 'PDF AI 右栏' },
  // 划线颜色（ParaRead 联动）：颜色带含义，名字能改能加减，和 ParaRead 共用一份
  { id: 'hlKinds', pg: 'pdf', grp: '划线颜色', label: '划线颜色和含义', desc: '选中 PDF 中的文字时工具栏上的按钮，快捷键 1 到 4；写入配对笔记，与 ParaRead 共用。重命名时询问是否一并修改已有内容', kw: '划线 高亮 颜色 重点 定义 想引用 看不懂 ParaRead highlight' },
  // 送进Anki（task-tz7y3，方向 B「AI 先改成卡，一张张过」）：笔记类型、牌组照 ChatCards，出卡用哪家 AI，整个库没送的一次出卡
  { id: 'anki', pg: 'pdf', grp: '发送到 Anki', label: 'Anki', desc: '笔记类型、样式照 ChatCards（学习卡 · 问答），课程和 PDF 写进标签', kw: 'Anki 卡片 导出 出卡 AnkiConnect 连上 我的疑惑' },
  { id: 'ankiDeck', pg: 'pdf', grp: '发送到 Anki', label: '目标牌组', desc: '按文件夹分牌组；直接放在课里的用 PDF 的名字，库根目录的进「知识」。例：课程/ecp/Week 2/补充材料 → 课程::ecp::Week 2::补充材料', kw: 'Anki 牌组 deck 课程' },
  { id: 'ankiSides', pg: 'pdf', grp: '发送到 Anki', label: '包括旁支提问', desc: '旁支的卡背面多一栏「原文」：被问的那一句', kw: 'Anki 旁支 出卡' },
  { id: 'ankiEngine', pg: 'pdf', grp: '发送到 Anki', label: '制卡 AI 引擎', desc: '默认与设置 › AI 相同', kw: 'Anki 出卡 AI 模型 改写' },
  { id: 'ankiOff', pg: 'pdf', grp: '发送到 Anki', label: 'Anki 不可用时', desc: '保留选中的卡片，Anki 可用后发送', kw: 'Anki AnkiConnect 插件 安装 没开' },
  { id: 'ankiAll', pg: 'pdf', grp: '发送到 Anki', label: '全库 PDF 提问', desc: '整个库问过的，没送的一次出卡', kw: 'Anki 出卡 整个库 全部' },
  // ---------- 网页和视频 ----------
  { id: 'engine', pg: 'web', grp: '网页', label: '搜索引擎', desc: '在地址栏和 {k:search} 中输入非网址时使用', kw: '搜索引擎 谷歌 百度 必应 Google Bing' },
  { id: 'newTab', pg: 'web', grp: '网页', label: '新标签页打开方式', desc: '{k:web-new-tab} 和标签页栏的 +', kw: '新标签 首页 主页 起始页 书签首页' },
  { id: 'chrome', pg: 'web', grp: '网页', label: 'Chrome 登录信息', desc: '把 Chrome 里的登录带进右栏网页；macOS 会问一次钥匙串', kw: 'Chrome 登录 cookie 导入 账号' },
  { id: 'ext', pg: 'web', grp: '网页', label: 'Chrome 插件', desc: '权限见各插件', kw: 'Chrome 插件 扩展 extension' },
  { id: 'hoverTabs', pg: 'web', grp: '网页', label: '鼠标悬停时展开标签页', desc: '关闭后点标签页条最上面的「展开标签页」展开', kw: '标签页 竖排 悬停 展开 侧边栏 vertical tabs hover' },
  { id: 'keepRecent', pg: 'web', grp: '网页', label: '记录浏览历史', desc: '在左栏「最近」中显示，仅存储在本机', kw: '最近 历史 网页 记录 隐私 history' },
  { id: 'dlDir', pg: 'web', grp: '下载', label: '下载位置', kw: '下载 文件 保存 download' },
  { id: 'soniox', pg: 'web', grp: '视频', label: '听写（Soniox）密钥', desc: '用于生成字幕和费曼的语音输入；加密存储在本机', kw: 'Soniox 密钥 key 听写 字幕 语音 费曼 麦克风 voice' },
  { id: 'subsShow', pg: 'web', grp: '视频', label: '字幕显示和记录', desc: '在「视频」设置中修改', kw: '字幕 显示 视频条 自动 生成 听写 视频' },
  // ---------- AI ----------
  { id: 'aiDefault', pg: 'ai', grp: '默认', label: '默认 AI 引擎', desc: '未单独设置的功能使用此引擎', kw: 'AI 引擎 默认 模型 Claude Codex Gemini OpenCode API Ollama' },
  { id: 'fChat', pg: 'ai', grp: '按功能设置', label: 'AI 对话', desc: '右栏 AI 对话，含读 PDF 提问', kw: 'AI 对话 聊天' },
  { id: 'fDream', pg: 'ai', grp: '按功能设置', label: '梦游', desc: '夜里整理收件箱、写报告、做可视化', kw: '梦游 AI' },
  { id: 'fVision', pg: 'ai', grp: '按功能设置', label: '识图', desc: '视频框选提问、拍照识别导图；Claude、GPT 支持图片', kw: '看图 图片 识别' },
  { id: 'fInk', pg: 'ai', grp: '按功能设置', label: '手写转成文字', desc: '白板上的手写识别成文字卡片；可选本机的看图模型，均不可用时使用 macOS 自带的文字识别', kw: '手写 识别 转文字 白板 笔迹 OCR Qwen 本机模型 handwriting' },
  { id: 'fTrans', pg: 'ai', grp: '按功能设置', label: '翻译', desc: '网页和视频字幕的双语翻译', kw: '翻译 双语' },
  { id: 'fQuick', pg: 'ai', grp: '按功能设置', label: '轻量任务', desc: '视频摘要、起名、插件里的快问', kw: '小活 摘要 起名' },
  { id: 'ai-size', pg: 'ai', grp: '显示', label: 'AI 对话字号', desc: '和鼠标停在 AI 栏按 {k:zoom-in} {k:zoom-out} 是同一个设置', kw: '字号 字体 大小 缩放 看不清' },
  { id: 'omni', pg: 'ai', grp: '权限', label: '全能模式', desc: '开启：可读写本机文件、运行命令、联网；关闭：仅在库内新建、重命名、移动、删除笔记。与 AI 输入框下方的开关相同', kw: '全能 权限 命令 读写' },
  { id: 'parallel', pg: 'ai', grp: '权限', label: '并发对话数', desc: '超出的对话排队，依次回答', kw: '同时 并发 排队 并行 几段' },
  // 回答里的链接（task-3e53q，cite-names.tsx）：AI 没写成链接的笔记名也认，能关；不认的名字
  { id: 'citeNames', pg: 'ai', grp: '回答里的链接', label: '将回答中的笔记名转为链接', desc: '仅识别库中唯一、AI 本轮读取过或带书名号的笔记名', kw: '链接 引用 名字 自动 认 笔记名 cite' },
  { id: 'citeSkip', pg: 'ai', grp: '回答里的链接', label: '不识别的名称', desc: '每行一个。「笔记」「计划」「待办」「未命名」「第一条」等常见名称默认不识别', kw: '链接 不认 名单 忽略 常见名' },
  // iPhone / iPad 用这台 Mac 的 AI（task-wwqf0，main/mobile-ai/）
  { id: 'mobileAi', pg: 'ai', grp: 'iPhone 和 iPad', label: '允许 iPhone / iPad 使用本机的 AI', desc: '在同一 Wi‑Fi 下，手机和平板提问时优先使用本机的命令行回答；Mac 睡眠或不在同一网络时改用云端。默认关闭', kw: 'iPhone iPad 手机 平板 配对 二维码 扫码 局域网 Bonjour' },
  // 各家命令行（task-m55m7）：版本、自查能不能用、拉到几个模型、检查更新 / 更新（settings-engines.tsx）
  { id: 'cliClaude', pg: 'ai', grp: '命令行工具', label: 'Claude Code', desc: '版本、可用性、模型；检查更新', kw: '版本 更新 升级 兼容 命令行 模型 claude update' },
  { id: 'cliCodex', pg: 'ai', grp: '命令行工具', label: 'Codex', desc: '版本、可用性、模型；检查更新', kw: '版本 更新 升级 兼容 命令行 模型 codex update' },
  { id: 'cliGemini', pg: 'ai', grp: '命令行工具', label: 'Gemini', desc: '版本、可用性、模型；检查更新', kw: '版本 更新 升级 兼容 命令行 模型 gemini' },
  { id: 'cliOpencode', pg: 'ai', grp: '命令行工具', label: 'OpenCode', desc: '版本、可用性、模型；检查更新', kw: '版本 更新 升级 兼容 命令行 模型 opencode upgrade' },
  // API Key、本机模型（task-587os，settings-sources.tsx）：一家一行，Key 存在钥匙串、只露后 4 位
  { id: 'keyAnthropic', pg: 'ai', grp: 'API Key', label: 'Claude API', desc: 'Anthropic 的 Key，存在钥匙串', kw: 'API Key 密钥 Anthropic Claude 钥匙串' },
  { id: 'keyOpenai', pg: 'ai', grp: 'API Key', label: 'OpenAI API', desc: 'OpenAI 的 Key，存在钥匙串', kw: 'API Key 密钥 OpenAI GPT 钥匙串' },
  { id: 'keyDeepseek', pg: 'ai', grp: 'API Key', label: 'DeepSeek API', desc: 'DeepSeek 的 Key，存在钥匙串', kw: 'API Key 密钥 DeepSeek 钥匙串' },
  { id: 'keyOpenrouter', pg: 'ai', grp: 'API Key', label: 'OpenRouter API', desc: 'OpenRouter 的 Key，存在钥匙串', kw: 'API Key 密钥 OpenRouter 钥匙串' },
  { id: 'keyAdd', pg: 'ai', grp: 'API Key', label: '添加引擎', desc: '填写 API Key：验证通过后保存', kw: 'API Key 密钥 加 填' },
  { id: 'localOllama', pg: 'ai', grp: '本机模型', label: 'Ollama', desc: '本机模型，免费', kw: '本机 模型 Ollama 本地 离线' },
  { id: 'localLmstudio', pg: 'ai', grp: '本机模型', label: 'LM Studio', desc: '本机模型，免费', kw: '本机 模型 LM Studio 本地 离线' },
  // ---------- 梦游（照现在的页） ----------
  // ---------- 选中小条（task-26nz7） ----------
  { id: 'barList', pg: 'selbar', grp: '按钮', label: '工具栏上的按钮', desc: '条上最多 5 颗，其余收进 ⋯ 或不出现；能加自己的', kw: '小条 工具条 选中 Monica 按钮 自定义 提示词 排序' },
  { id: 'barOn', pg: 'selbar', grp: '显示时机', label: '选中文字时显示工具栏', desc: '关闭时所有位置均不弹出，快捷键仍可用', kw: '小条 工具条 不弹 弹出 Monica' },
  // ---------- 回答下面那排（task-eavzx） ----------
  { id: 'replyList', pg: 'replies', grp: '快捷回复', label: '快捷回复', desc: '点击发送预设内容；数量不限，放不下的自动收进 ⋯；可添加自定义', kw: '回答 快捷回复 还是不懂 换个方式讲 做个可视化 按钮 自定义 排序 提示词' },
  { id: 'replyFixed', pg: 'replies', grp: '功能按钮', label: '回答下面的功能按钮', desc: '拷贝、插进文档、⋯ 固定在左边', kw: '回答 拷贝 插进文档 存进收件箱' },
  { id: 'barSites', pg: 'selbar', grp: '不显示的网站', label: '不显示的网站', desc: '默认在所有位置弹出；保存在库中', kw: '小条 工具条 不弹 网站 名单 Monica' },
  { id: 'dAuto', pg: 'dream', grp: '梦游时间', label: '自动梦游', desc: '关闭后仅在点击「立即梦游」时梦游', kw: '梦游 自动 闲时' },
  { id: 'dIdle', pg: 'dream', grp: '梦游时间', label: '空闲时间', desc: '键盘和鼠标无操作的时长', kw: '梦游 闲' },
  { id: 'dGap', pg: 'dream', grp: '梦游时间', label: '最短间隔', desc: '从上次梦游完算起', kw: '梦游 间隔' },
  { id: 'dWait', pg: 'dream', grp: '梦游时间', label: '等待上一份报告处理完', desc: '上一份还有没收下、没丢掉的就不自己梦游', kw: '梦游 报告' },
  { id: 'dSteps', pg: 'dream', grp: '任务', label: '任务', desc: '归类、重命名、补双链、写小结、可视化…八项各有开关', kw: '梦游 归类 改名 双链 可视化 小结 重复' },
  { id: 'dRoles', pg: 'dream', grp: '库结构', label: '库结构', desc: '每个文件夹是收件箱、课程、日记还是归档；确认后存在库里，梦游照它整理', kw: '梦游 分类法 文件夹 角色 PARA 收件箱 Inbox 归档' },
  { id: 'dFolders', pg: 'dream', grp: '可修改的文件夹', label: '可修改的文件夹', desc: '梦游只在勾上的文件夹里改字、建文件', kw: '梦游 文件夹 分类' },
  { id: 'dTake', pg: 'dream', grp: '收下方式', label: '收下方式', desc: '先预览，收下才进库；或改完直接收下', kw: '梦游 预览 收下' },
  { id: 'dAi', pg: 'dream', grp: 'AI 引擎', label: '梦游 AI 引擎', desc: '在设置 › AI 的「梦游」那一行换', kw: '梦游 AI 引擎' },
  // ---------- 自动化（task-i921u「当……就……」：软件自带的周记、梦游、定时整理收件箱，和数据库里建的规则） ----------
  { id: 'autoAll', pg: 'auto', grp: '启用全部规则', label: '自动化', desc: '关闭后暂停全部规则，重新开启不补运行', kw: '自动化 总开关 暂停 规则 当 就 automation' },
  { id: 'autoMissed', pg: 'auto', grp: '启用全部规则', label: '错过的定时规则', desc: '打开画布笔记时的定时任务处理', kw: '自动化 错过 补跑 关机 定时' },
  { id: 'autoTell', pg: 'auto', grp: '启用全部规则', label: '运行后通知', desc: '底栏提示可撤销；周记、发通知这一步另加系统通知', kw: '自动化 通知 提示' },
  { id: 'autoWeekly', pg: 'auto', grp: '内置', label: '周记', desc: '到点新建本周那篇；点进去改哪天、什么时候、模板', kw: '自动化 周记 每周 立即运行' },
  { id: 'autoDream', pg: 'auto', grp: '内置', label: '梦游', desc: '没人动时自己整理；开关和梦游页是同一个', kw: '自动化 梦游 闲时' },
  { id: 'autoInbox', pg: 'auto', grp: '内置', label: '定时整理收件箱', desc: '到点让 AI 把收件箱分进各个分类', kw: '自动化 整理收件箱 定时 立即运行' },
  { id: 'autoBase', pg: 'auto', grp: '数据库里建的', label: '数据库里建的', desc: '在数据库块头「自动化」里建的规则，开关和数据库那边是同一个', kw: '自动化 数据库 规则 当 如果 就' },
  { id: 'autoRecent', pg: 'auto', grp: '最近运行', label: '最近运行', desc: '时间、任务、结果', kw: '自动化 记录 最近 撤回' },
  { id: 'weekDay', pg: 'auto', sub: 'weekly', grp: '周记', label: '每周几', desc: '当天到时间新建；本周周记已存在时不新建，仅补充内容', kw: '周记 星期 周几 每周' },
  { id: 'weekAt', pg: 'auto', sub: 'weekly', grp: '周记', label: '几点', desc: 'Mac 关机或画布笔记未运行时，下次打开后补运行一次', kw: '周记 时间 几点' },
  { id: 'weekFolder', pg: 'auto', sub: 'weekly', grp: '周记', label: '放在', desc: '新笔记所在的顶级分类', kw: '周记 文件夹' },
  { id: 'weekTitle', pg: 'auto', sub: 'weekly', grp: '周记', label: '标题', kw: '周记 标题 周 ISO' },
  { id: 'weekTpl', pg: 'auto', sub: 'weekly', grp: '周记', label: '模板', kw: '周记 模板' },
  { id: 'weekAi', pg: 'auto', sub: 'weekly', grp: '周记', label: '建好以后让 AI 先填一段', kw: '周记 AI 摘要 写这周的周记' },
  { id: 'weekMerge', pg: 'auto', sub: 'weekly', grp: '周记', label: '梦游的「写本周小结」', desc: '并进这里：梦游不再另写一篇小结，周记只有这一篇', kw: '周记 梦游 小结' },
  { id: 'weekRemind', pg: 'auto', sub: 'weekly', grp: '周记', label: '建好就提醒', desc: '发送系统通知，并添加一条今天 21:00 提醒撰写的待办，由画布今日提醒', kw: '周记 提醒 通知 待办' },
  { id: 'weekRun', pg: 'auto', sub: 'weekly', grp: '周记', label: '立即运行', kw: '周记 现在 试 跑' },
  // ---------- 库 ----------
  { id: 'vaultNow', pg: 'vault', grp: '当前库', label: '当前库', desc: '一个普通文件夹，里面是 md 文件', kw: '库 文件夹 换库 vault' },
  { id: 'import', pg: 'vault', grp: '导入', label: '导入笔记', desc: '从备忘录或 Obsidian 导入到收件箱', kw: '导入 Obsidian 备忘录 迁移' },
  // 同步来源（设计页 61）：Get笔记 这些服务定时拉进库
  { id: 'sources', pg: 'vault', grp: '同步来源', label: '同步来源', desc: '定时从其他服务导入，只读', kw: 'Get笔记 getnote 得到 Readwise flomo 同步 拉取 sync source' },
  // ---------- Git和同步 ----------
  { id: 'gitId', pg: 'git', grp: '提交', label: '提交署名', desc: '每次提交记进历史的名字和邮箱', kw: '署名 名字 邮箱 作者' },
  { id: 'autoCommit', pg: 'git', grp: '提交', label: '自动提交', desc: '定时提交改动，退出和切换库时也提交', kw: '自动提交 间隔 commit' },
  { id: 'hideInternal', pg: 'git', grp: '提交', label: '在历史中隐藏应用设置文件', kw: '历史 设置文件 隐藏' },
  { id: 'remote', pg: 'git', grp: '同步', label: '远程地址', desc: 'GitHub 之类的远程仓库', kw: '远程 GitHub 地址 仓库 remote' },
  { id: 'autoSync', pg: 'git', grp: '同步', label: '自动同步', desc: '同步 = 提交、拉取、推送；仅在点击「同步」时联网', kw: '自动同步 定时 推 拉 push pull' },
  { id: 'pullOpen', pg: 'git', grp: '同步', label: '打开库时拉取', desc: '获取其他设备的修改', kw: '拉 pull 打开 启动' },
  { id: 'pushQuit', pg: 'git', grp: '同步', label: '退出前推送', desc: '退出时多等几秒', kw: '推 push 退出' },
  { id: 'conflict', pg: 'git', grp: '同步', label: '冲突处理', desc: '不同位置的修改自动合并；同一处修改时，原处保留远程版本，本机版本另存为副本，在「解决冲突」中选择', kw: '冲突 合并 conflict' },
  { id: 'largeFiles', pg: 'git', grp: '大文件', label: '大于 20 MB 的文件', desc: '同步会变慢；GIF 可以转换为视频', kw: '大文件 GIF 动图 视频 MP4 转换 体积' },
  { id: 'ignore', pg: 'git', grp: 'Git 忽略', label: '忽略的文件', desc: '写在库里的 .gitignore', kw: 'gitignore 忽略 大文件 排除' },
  { id: 'backup', pg: 'git', grp: '备份', label: '每日备份到', desc: '未设置远程时，Git 历史仅保存在本机；另存一份到 iCloud 云盘或外接磁盘', kw: '备份 iCloud 外接盘 安全' },
  // ---------- 隐私和联网 ----------
  { id: 'netList', pg: 'privacy', grp: '联网项目', label: '检查更新', desc: '连 GitHub Release；打开 30 秒后一次，之后每 6 小时', kw: '联网 隐私 更新' },
  { id: 'netFamily', pg: 'privacy', grp: '联网项目', label: '每天获取家族应用列表', desc: 'apps.us-cloud.uk；检查家族是否有新应用，关闭后仅使用内置名单', kw: '家族 名单 联网 软件家族 总站' },
  { id: 'netAd', pg: 'privacy', grp: '联网项目', label: '广告拦截规则', desc: '每周获取一次 EasyList、EasyPrivacy；关闭后网页不拦截广告', kw: '拦广告 联网' },
  { id: 'netWeread', pg: 'privacy', grp: '联网项目', label: '微信读书同步划线', desc: '阅读微信读书时将每本书的划线和想法同步到「阅读」；与「微信读书 › 常规」中的开关相同', kw: '微信读书 同步 联网' },
  { id: 'netGit', pg: 'privacy', grp: '联网项目', label: 'Git 同步', desc: '仅手动同步或开启自动同步时', kw: '同步 联网' },
  { id: 'netAi', pg: 'privacy', grp: '联网项目', label: 'AI、翻译、听写', desc: '提问、翻译、生成字幕和空闲梦游时，由各 AI 的命令行或接口联网；应用本身不上传笔记', kw: 'AI 联网 隐私 数据 梦游' },
  { id: 'netWeb', pg: 'privacy', grp: '联网项目', label: '网页、书签图标、视频卡片', desc: '右栏打开的网页、新标签页上的书签图标、白板上视频卡的标题和封面，在打开时联网；登录微信读书后，打开应用时会检查登录状态', kw: '网页 图标 联网 网站' },
  { id: 'netMcp', pg: 'privacy', grp: '不收集的数据', label: '对外接口', desc: '默认关闭；开启后也仅允许本机程序连接，不开放网络端口；调用记录仅保存在本机', kw: '对外接口 隐私 联网' },
  { id: 'netNone', pg: 'privacy', grp: '不收集的数据', label: '不收集使用数据', desc: '无统计、无崩溃报告，语义索引在本机计算', kw: '统计 隐私 数据 收集' },
  // ---------- 软件家族（task-59o3v）：每个软件一项，搜软件名、「下载」「联动」「家族」都到这一页、那一张表闪一下 ----------
  { id: 'fam-canvas-today', pg: 'family', grp: '可连接的应用', label: '画布今日', desc: '在待办中显示「在画布今日中打开」，共用同一个库', kw: '家族 联动 下载 打开 Canvas Today 任务 待办' },
  { id: 'fam-pararead', pg: 'family', grp: '可连接的应用', label: 'ParaRead', desc: '在 ParaRead 中双语阅读 PDF，写入配对笔记', kw: '家族 联动 下载 打开 论文 双语 PDF' },
  { id: 'fam-meetcaption', pg: 'family', grp: '可连接的应用', label: 'MeetCaption', desc: '课堂笔记和会议纪要写入库', kw: '家族 联动 下载 打开 字幕 会议 纪要' },
  { id: 'fam-bookmarkkeeper', pg: 'family', grp: '可连接的应用', label: 'BookmarkKeeper', desc: '网页新标签页；在插件 › 书签管家中设置', kw: '家族 联动 下载 打开 书签 新标签页' },
  { id: 'fam-chatcards', pg: 'family', grp: '可连接的应用', label: 'ChatCards', desc: '卡片格式一致，可在 Anki 中一起复习', kw: '家族 联动 下载 打开 Anki 卡片 Anki Learn' },
  { id: 'fam-askfree', pg: 'family', grp: '其他应用', label: 'Ask Free', desc: '按快捷键语音提问，AI 根据屏幕内容回答', kw: '家族 下载 打开' },
  { id: 'fam-getnewword', pg: 'family', grp: '其他应用', label: 'GetNewWord', desc: '框选外语单词，即时显示在句中的释义', kw: '家族 下载 打开 单词 Anki' },
  { id: 'fam-typeright', pg: 'family', grp: '其他应用', label: 'TypeRight', desc: 'Mac 上的英文输入助手', kw: '家族 下载 打开 英文 打字' },
  { id: 'fam-dispatch', pg: 'family', grp: '其他应用', label: 'Dispatch', desc: 'Claude Code 和 Codex 的 Mac 客户端', kw: '家族 下载 打开 Claude Code Codex' },
  // ---------- 插件（照现在的页） ----------
  // 位置（2026-12-12 设计页「插件放哪和插件规范」）：顶栏那一排放哪、每个插件放哪、恢复默认位置
  { id: 'plTopWhere', pg: 'plugins', grp: '位置', label: '顶栏插件', desc: '作用在笔记和整个应用上的插件', kw: '插件 位置 顶栏 左边 右边 最右一列 拼图 固定' },
  { id: 'plPlaces', pg: 'plugins', grp: '位置', label: '插件位置', desc: '每个插件放在网页栏、顶栏、拼图或隐藏', kw: '插件 位置 网页栏 顶栏 拼图 隐藏 固定 取消固定 两处都放' },
  { id: 'plPlaceReset', pg: 'plugins', grp: '位置', label: '恢复默认位置', desc: '作用在网页上的放网页栏，作用在笔记和整个应用上的放顶栏', kw: '插件 位置 恢复 默认' },
  { id: 'plClip', pg: 'plugins', grp: '内置插件', label: '剪藏', desc: '点击图标、剪藏到哪里、配对、正文和截图、按网站、AI 摘要', kw: '剪藏 插件 配对 截图 高亮 摘要' },
  { id: 'plVideo', pg: 'plugins', grp: '内置插件', label: '视频', desc: '视频条、字幕、记下这一刻、框一块问', kw: '视频 插件 字幕 双语字幕 听写 记下这一刻 框一块问 时间轴 时刻' },
  { id: 'plTranslate', pg: 'plugins', grp: '内置插件', label: '翻译', desc: '翻译服务、翻译范围、译文样式', kw: '翻译 插件 双语 引擎 DeepSeek 对照 只看译文' },
  { id: 'plBook', pg: 'plugins', grp: '内置插件', label: '书签管家', desc: '新标签页、书签、AI 整理', kw: '书签 插件 BookmarkKeeper 书签首页 快捷书签' },
  { id: 'plWeread', pg: 'plugins', grp: '内置插件', label: '微信读书', desc: '划线插入当前文档；划线和想法同步到「阅读」', kw: '微信读书 插件 划线' },
  { id: 'plAd', pg: 'plugins', grp: '内置插件', label: '拦广告', desc: '规则列表、自定义规则、例外网站、统计', kw: '广告 插件 拦截 EasyList EasyPrivacy 订阅' },
  // ---------- 快捷键 ----------
  // ---------- Chrome 扩展程序（task-katl3） ----------
  { id: 'chState', pg: 'chrome', grp: '连接', label: '状态', desc: '未安装、未配对或已连接', kw: 'Chrome 扩展程序 插件 浏览器 剪藏 配对 连接 Web Clipper' },
  { id: 'chInstall', pg: 'chrome', grp: '安装', label: '安装到 Chrome', desc: '在 Chrome 的扩展程序页面打开开发者模式，加载已解压的扩展程序', kw: 'Chrome 扩展程序 安装 开发者模式 加载已解压的扩展程序 chrome://extensions' },
  { id: 'chPort', pg: 'chrome', grp: '连接', label: '本机端口', desc: '只接受本机上这个扩展程序的连接', kw: 'Chrome 扩展程序 端口 本机 127.0.0.1' },
  { id: 'kQuick', pg: 'keys', grp: '全局', label: '速记', desc: '全局都能按', kw: '快捷键 速记' },
  { id: 'k-cmd-ask-ai', pg: 'keys', grp: '命令', label: '打开 / 关闭 AI', desc: '在网页里也能按', kw: '快捷键 AI' },
  { id: 'k-cmd-new-note', pg: 'keys', grp: '命令', label: '新建笔记', desc: '', kw: '快捷键 新建' },
  { id: 'kSnap', pg: 'keys', grp: '播放视频时', label: '记下这一刻', desc: '视频页', kw: '快捷键 视频 截图' },
  { id: 'kBox', pg: 'keys', grp: '播放视频时', label: '框一块问', desc: '视频页', kw: '快捷键 视频 框 问' },
  { id: 'kVideoOn', pg: 'keys', grp: '播放视频时', label: '视频快捷键生效范围', desc: '仅视频页、所有网页', kw: '快捷键 视频 插件 扩展程序 冲突 沉浸式翻译' },
  // ---------- 个性化（task-9pkxa） ----------
  { id: 'customOn', pg: 'personal', grp: '自定义指令', label: '启用自定义指令', desc: '关闭后保留内容，不带给 AI', kw: '自定义指令 指令 说明 长期说明 偏好 prompt 系统提示 用于' },
  { id: 'customText', pg: 'personal', grp: '自定义指令', label: '自定义指令', kw: '自定义指令 指令 说明 长期说明 偏好 prompt' },
  { id: 'prompts', pg: 'personal', grp: '内置提示词', label: '内置提示词', desc: '默认开启，每次发给 AI 时附带；可查看、修改、关闭', kw: '提示词 prompt 默认 每次 讲解的写法 出图 出卡 翻译 梦游 课程笔记 写作规范 恢复默认 与默认比较' },
  { id: 'promptFmt', pg: 'personal', grp: '内置提示词', label: '格式规则', desc: '链接、公式、加粗、AI 块、待办的写法和回答语言，只能查看', kw: '提示词 格式 链接 双链 公式 LaTeX 加粗 AI 块 待办 回答语言 全能模式' },
  { id: 'memRef', pg: 'personal', grp: '记忆', label: '参考以前的对话', desc: '回答时可以搜索你以前的 AI 对话', kw: '记忆 以前的对话 聊天记录 搜索 memory' },
  { id: 'memGen', pg: 'personal', grp: '记忆', label: '从对话中生成记忆', desc: 'AI 记下你的偏好和长期有用的事，下次对话用上', kw: '记忆 记住 memory 偏好' },
  { id: 'memSens', pg: 'personal', grp: '记忆', label: '记住敏感话题', desc: '健康、宗教、政治等话题默认不记', kw: '记忆 敏感 隐私 健康 宗教 政治' },
  { id: 'memManage', pg: 'personal', grp: '记忆', label: '管理记忆', kw: '记忆 管理 编辑 删除 忘掉 memory' },
  { id: 'memList', pg: 'personal', sub: 'memory', grp: '记忆', label: '记忆', kw: '记忆 列表 搜索 添加 编辑 删除 删除全部' },
  { id: 'memImport', pg: 'personal', grp: '记忆', label: '导入记忆', desc: '从 Claude、ChatGPT 导出的记忆，或一份 Markdown', kw: '记忆 导入 Claude ChatGPT Markdown' },
  { id: 'memExport', pg: 'personal', grp: '记忆', label: '导出记忆', desc: '保存为 Markdown 文件', kw: '记忆 导出 Markdown 备份' },
  { id: 'folderRules', pg: 'personal', grp: '文件夹指令', label: '文件夹指令', desc: '在这个文件夹里提问时，加在自定义指令后面', kw: '文件夹指令 文件夹 项目 课程 指令 叠加' },
  { id: 'folderAdd', pg: 'personal', grp: '文件夹指令', label: '添加文件夹指令', desc: '也可以在文件树里右键文件夹 ›「文件夹指令…」', kw: '文件夹指令 添加 选择文件夹' },
  // ---------- 对外接口（task-av5t8）：放在软件家族后面，搜「ParaRead」「家族」时家族那页排前面 ----------
  { id: 'mcpOn', pg: 'mcp', grp: '开关', label: '允许其他 AI 连接', desc: '仅限本机程序，不开放网络端口', kw: 'MCP 对外接口 Claude Code Codex 连接 接口 外部 AI' },
  { id: 'mcpCli', pg: 'mcp', grp: '开关', label: '命令行工具', desc: 'canvas-today：在终端里读写待办和日程', kw: 'canvas-today CLI 命令行 终端 terminal skill 用法说明' },
  { id: 'mcp-claude-code', pg: 'mcp', grp: 'AI 应用', label: 'Claude Code', kw: 'MCP 装上 claude mcp add 配置' },
  { id: 'mcp-claude-desktop', pg: 'mcp', grp: 'AI 应用', label: 'Claude 桌面版', kw: 'MCP Claude Desktop 拷贝配置 claude_desktop_config' },
  { id: 'mcp-codex', pg: 'mcp', grp: 'AI 应用', label: 'Codex', kw: 'MCP 装上 codex mcp add 配置' },
  { id: 'mcp-pararead', pg: 'mcp', grp: 'AI 应用', label: 'ParaRead', kw: 'MCP 接上' },
  { id: 'mcp-meetcaption', pg: 'mcp', grp: 'AI 应用', label: 'MeetCaption', kw: 'MCP 接上' },
  { id: 'mcp-other', pg: 'mcp', grp: 'AI 应用', label: '其他 AI', desc: '粘贴到 Cursor、Zed、OpenCode 等的 MCP 设置；每份配置单独授权，可单独撤销', kw: 'MCP Cursor Zed OpenCode 拷贝配置' },
  { id: 'mcpAuto', pg: 'mcp', grp: '自动化', label: '外部运行自动化', desc: '列出每条规则及其运行深链；允许外部 AI 运行和添加规则后在此开启，运行前先在画布笔记中确认', kw: 'MCP 自动化 深链 automation 命令行' },
  { id: 'mcpLog', pg: 'mcp', grp: '调用记录', label: '调用记录', desc: '调用方、时间、调用内容和返回字数；仅保存在本机', kw: 'MCP 记录 日志 调用 log' },
  // ---------- 高级 ----------
  { id: 'cfgDir', pg: 'advanced', grp: '本机数据', label: '应用设置目录', desc: '设置、对话截图、语义索引', kw: '设置文件 目录 位置' },
]

const PAGE_NAME = new Map(SETTINGS_PAGES.map((p) => [p.id, p.name]))
const BY_ID = new Map(SETTINGS_ITEMS.map((i) => [i.id, i]))

/** 这一项在哪一页；没有这一项给 null */
export const pageOf = (id: string): SettingsPageId | null => BY_ID.get(id)?.pg ?? null
export const settingsItem = (id: string): SettingsItem | null => BY_ID.get(id) ?? null

/**
 * 搜设置：每个词都要打中（名字、说明、别的叫法、组名、页名）；名字里有 3 分、别的叫法里有 2 分、组名里有 1 分，分高的在前，同分照表里的顺序。
 * also：同一句的另一种语言（task-zojmg：中文、英文都认，换语言后肌肉记忆不丢）
 */
export function searchSettings(query: string, also: (s: string) => string = (s) => s): SettingsItem[] {
  const both = (s: string) => (also(s) === s ? s : `${s} ${also(s)}`)
  return searchItems(SETTINGS_ITEMS, query, (it) => ({ label: both(it.label), desc: both(it.desc ?? ''), kw: it.kw, grp: both(it.grp), page: both(PAGE_NAME.get(it.pg) ?? '') }))
}
