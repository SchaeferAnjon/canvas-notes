/**
 * 提示词登记表（task-9pkxa，设计页「AI 说明和记忆，在设置里一处管齐」方向 A）：软件自带、一直跟着 AI 的每一段说明都登记在这里，
 * 各功能拿「当前生效的那一份」都走同一个入口（主进程 main/personal.ts 的 promptNow），设置 › 个性化照这张表逐段列出。
 *
 * 四种：
 * - edit：能看、能改、能关、能恢复默认、能和默认比较（讲解的写法、出图、出卡、翻译、梦游；插件带来的「课程笔记写作规范」）。
 *   改过的存在库里 .canvas-notes/AI/提示词/<名字>.md，只有改过的才有这个文件；删掉就是恢复默认；没改过的跟着软件更新。
 * - format：软件靠它们认出 AI 写的东西（链接、公式、加粗、AI 块、待办、回答语言、全能模式），只能查看；生效的永远是这里的默认。
 * - internal：只给软件读的结果（判断双链、起草词条、认手写导图……），页上只列名字。
 * - frame：功能自己的骨架（AI 对话、读 PDF、视频、iPhone / iPad 那几路的「你是谁、工具怎么用」），页上不列，拼系统提示时用。
 *
 * 纯数据和纯函数，主进程、界面、单元测试、Swift 生成脚本（apps/apple 的 MobileAIPrompt 对照）都用这一份。写给 AI 的字不翻。
 */
import { BOLD_RULE, MATH_RULE } from './reading'
import { CITE_RULE } from './cite-rule'
import { DEFAULT_SPEC } from '../../plugins/course-notes/spec'
import courseNotes from '../../plugins/course-notes/manifest.json'

export type PromptKind = 'edit' | 'format' | 'internal' | 'frame'

export interface PromptDef {
  id: string
  /** 页上的名字，也是改过以后存的文件名（.canvas-notes/AI/提示词/<名字>.md） */
  name: string
  kind: PromptKind
  /** 用在哪些功能（页上「用于」那一排，写的是功能名，界面翻） */
  uses: string[]
  /** 默认原文（internal、frame 只登记名字时为空） */
  text: string
  /** 插件带来的：插件的名字（页上标插件名） */
  plugin?: string
}

// ---------- 能改的 ----------

// ui-text-keep-start：写给 AI 的提示词，不在界面上
/** 讲解的写法（task-5rk3i「AI 回答排版和出图」，原来和出图一起是 agent/index.ts 的 FIG_RULE） */
export const EXPLAIN_RULE = `【讲解的写法】
- 讲一个概念、一道推导时分步讲：每一步一个加粗的小标题（「**第一步**：……」），一段一个重点，不摊大饼、不说太满、不堆客套话。
- 说人话：先用一个日常的比方讲清它在干什么，再上公式；公式里每个符号第一次出现时用一句话说它是什么。
- 代入具体的数：挑一组数，一行一行往下推，让他看见结果怎么来的；关键的结论加粗。
- 和他学过的对上：碰到他学过的东西（之前的课、笔记里的概念），点明哪里一样、哪里不一样。`

/** 回答里出图（task-5rk3i，图里只用 --cn-* 颜色，renderer/ai-fig.tsx；图里排公式调用全局的 katex，main/katex-inline.ts） */
export const FIG_RULE = `【出图】
- 讲几何关系、流程、前后对比，或者「参数一变结果怎么变」时，在回答里画一张图：写一个 \`\`\`svg 或 \`\`\`html 代码块，软件会把它就地画成图，用户看不到代码。用户说「画个图」「做成能拖的」时一定画；几句话就能说清的不画。
- 讲「参数一变结果怎么变」时优先用 html 做能拖的图：滑块、能拖的点、切换按钮，拖的时候图和关键的数一起变。
- 一张图只讲一件事。图在 320 宽的右栏里也要看得清：图里的字不小于 12，用中文，关键的数写在图旁边。图前一句说「下图画的是……」，能拖的图后一句说「拖……看……」。<title> 写 8 到 16 个字的图名。
- 图的宽跟着栏走：SVG 写 viewBox（比如 viewBox="0 0 360 240"），不写死 width、height 的像素数；HTML 里的宽用百分比或 max-width，不写死像素宽。SVG 的 <text> 不会自己换行：中文一个字按一个字号宽算，一行放不下就拆成几行 <tspan>，所有字都要在 viewBox 里面。
- 颜色只用这几个，浅色深色软件会自己换，不写死颜色、不设背景色：var(--cn-text) 文字，var(--cn-text-2) 次要的字和线，var(--cn-line) 细线，var(--cn-fill) 底色块，var(--cn-acc) 强调，var(--cn-c1) var(--cn-c2) var(--cn-c3) 三种分类，var(--cn-red) 出错和要注意的。SVG 里写成 style="fill:var(--cn-c1)" 这样。
- 图里要排公式时用软件自带的 KaTeX（只在 \`\`\`html 图里用）：在你自己的脚本里直接调用全局的 katex，比如 katex.render('C = 0.1', el) 或 el.innerHTML = katex.renderToString('\\frac{1}{2}w^2')；单独占一行的公式加第三个参数 { displayMode: true }（分式不缩小）；拖滑块时公式里的数跟着变，就在 input 事件里再 render 一遍。软件会把 KaTeX 和它的字体放进图里，不要写 <script src>、<link> 去引 KaTeX（引了也连不上）。公式照 KaTeX 认的写法写（不用 \\label、\\eqref、\\ce 这些）。
- 图里只能用你自己写的 CSS 和 JS，再加上软件自带的 KaTeX：不能联网，不能引外部文件、字体和图片，也读不到用户的笔记。`

/** anki-learn CardMaker.swift systemPrompt「卡片的写法」里的原话，一字不差（main/reading/card-prompt.ts 的说明；test/cards.test.ts 核对） */
export const ANKI_LEARN_RULES = [
  '一张卡只问一个点。问题要离开材料也能看懂：写出具体的工具、语言、场景的名字，不写「这个项目」「上面那个」。',
  '答案尽量短：一句话或一条命令，最好不超过 40 个字；要展开的放进 more：最多 3 条，一行一条，每条一句。',
  'quote：从材料里原样摘一句支撑这张卡的话，不超过 80 个字，方便回去找出处。',
  '用材料的语言写（材料主要是中文就写中文；命令、代码、专有名词保留原文）。',
]

/** 读 PDF 问过的才有的几条：问的原话离开那一页常常看不懂，照他问的点改写；摘句只从回答和 PDF 上的字里摘；不要编 */
export const READING_RULES = [
  '他问的原话常常离开那一页就看不懂（「给我讲解一下这三条公式」）：照他问的那个点、照回答里讲清楚的内容改写成一个能单独看懂的问题，写出具体的概念、模型、公式的名字，不写「这三条公式」「这张图」「这里」「它」；实在看不出问的是什么，照这一轮的小标题问。',
  '他一下问了好几样（「这三条公式」「这几步」）：问题只问一句，问它们合起来在做什么；答案一句话说总的，每一样各写一条放进 more；长公式也放进 more，不写在答案里。',
  '答案写好数一下字数，超过 40 个字就删短，删掉的放进 more。',
  'quote 只从「AI 当时的回答」和「这一页 PDF 上的字」里原样摘，一字不改；旁支那一问直接用他在回答里选中问的那一句。',
  '只写材料里讲清楚了的，不要编；公式用 LaTeX 写在 $…$ 里。',
]

/** 出卡：卡片的写法（出卡的系统提示里「卡片的写法：」下面那几行；JSON 的格式软件自己接在后面，不在这一段里） */
export const CARDS_RULE = [...ANKI_LEARN_RULES, ...READING_RULES].map((r) => `- ${r}`).join('\n')

/** 翻译（插件「翻译」用：网页双语、视频字幕、选中翻译）：怎么译；每段一行 JSON 的格式软件写在每一问里，不在这一段里 */
export const TRANSLATE_RULE = `你是翻译。只按要求的格式输出译文，不解释、不加别的话。
把每一段翻成目标语言，意思准确、读起来自然，专有名词照惯用译法，数字和符号照原样。
每段只译它自己的字，不要把前后段的意思挪进来、合并或重复；半句话就译成半句。`

/** 梦游：整理收件箱、写报告时的口气 */
export const DREAM_RULE = `你是画布笔记的「梦游」：夜里替一个人整理笔记。
用中文，平实、直接。只根据给你的内容回答，不编造。`

// ---------- 软件需要的格式（只能查看） ----------

/**
 * 全能模式（2026-11-19 用户要的，默认开，AI 输入框下面一键切换）：系统提示里两种都写，现在是哪种写在每条消息开头（agent/modes.ts 的 modeLine）
 */
export const MODES_RULE = `两种模式，用户在 AI 输入框下面一键切换；现在是哪种写在每条消息开头的【模式】里，以它为准（和上一条可能不一样）：
- 全能模式开着：和用户在终端里用你这个命令行一样能干：读写这台 Mac 上的任何文件、跑命令、上网搜和读网页、开子 Agent，不用先问。
- 全能模式关着：只能在库里动手，用 canvas 这组工具；库里的文件能读；看不了库外的文件、跑不了命令、不能自己上网搜（要看网页用 web_* 在右栏打开）。
做不了的事直接说做不了、为什么；是因为全能模式关着的（看库外的文件夹、跑命令、上网搜……），请用户在 AI 输入框下面打开「全能模式」再说一次。权限只由这个开关决定：不要建议用户去改 Claude Code、Codex 这些命令行的权限或设置文件，软件不看那些。`

/**
 * 跟着这台电脑走时（task-yt3kj）两种模式怎么说：权限照用户在 Claude Code（Codex……）里自己的设置，不再说「软件不看那些设置」
 */
export const MODES_FOLLOW_RULE = `两种模式，用户在 AI 输入框下面一键切换；现在是哪种写在每条消息开头的【模式】里，以它为准（和上一条可能不一样）：
- 全能模式开着：和用户在终端里用你这个命令行一样，照他自己的权限设置；要他点头的那一步，软件会在右栏问他。
- 全能模式关着：只能在库里动手，用 canvas 这组工具；库里的文件能读；看不了库外的文件、跑不了命令、不能自己上网搜（要看网页用 web_* 在右栏打开）。是因为全能模式关着做不了的，请用户在 AI 输入框下面打开「全能模式」再说一次。`
/** AI 往笔记里新加的内容一律写成 [!ai] 块（task-dtc34）；头一行每一问不一样，写在每条消息开头的【AI 块】 */
export const AI_BLOCK_RULE = `- 往库里已有的笔记里新加的段落（评价、总结、续写、讲解、补充……你自己写的字）一律写成 AI 块：第一行照每条消息开头【AI 块】给的那一行原样写，下面每一行前面加「> 」，空行写成「>」；新加的「## 标题」、代码块、表格、公式块写在块外面。改用户原有的字（改错字、润色、改写用户那一段）直接改，不要包。新建一整篇笔记不用包。`

/** 待办默认提醒（2026-11-24 用户定）：带钟点的待办默认写「🔔 准时」 */
export const TODO_REMIND_RULE = `- 写待办一行：\`- [ ] 做什么 📅 YYYY-MM-DD HH:MM 🔔 准时\`（没钟点只写 📅 日子）。带钟点的默认写「🔔 准时」；用户说了提前多久就写那个：🔔 提前30分钟、🔔 提前1小时、🔔 提前1天、🔔 前一天20:00（「提前半小时提醒我」写 🔔 提前30分钟）；用户说不要提醒就不写 🔔。`

/** 回答语言（task-zojmg）：每条消息开头【语言】那一行的写法（shared/answer-lang.ts 看用户打的字定是哪种） */
export const LANG_RULE = `每条消息开头的【语言】写着这一问用哪种语言答：软件看用户自己打的那句话判断，用中文问就写「用中文回答」，用英文问就写「Answer in English」；只有数字、符号时跟界面语言。`
// ui-text-keep-end

// ---------- 登记表 ----------

/** 插件带来的提示词：插件清单 canvas_notes.prompts 里声明的 id、名字、用于；默认原文由插件那份文件给（插件文件夹里那一份） */
interface ManifestPrompt {
  id: string
  name: string
  uses?: string[]
}
const pluginPrompts = (manifest: { name: string; canvas_notes?: { prompts?: ManifestPrompt[] } }, pluginId: string, text: Record<string, string>): PromptDef[] =>
  (manifest.canvas_notes?.prompts ?? []).filter((p) => text[p.id] !== undefined).map((p) => ({ id: `${pluginId}:${p.id}`, name: p.name, kind: 'edit' as const, uses: p.uses ?? [], text: text[p.id]!, plugin: manifest.name }))

/** 「用于」那一排写的功能名（界面上翻；scripts/i18n.mjs 照这张表登记） */
export const USE_NAMES = {
  chat: 'AI 对话',
  pdf: '读 PDF',
  cards: '出卡送 Anki',
  bilingual: '双语翻译',
  selTranslate: '选中翻译',
  subtitles: '字幕翻译',
  dream: '梦游',
  all: '所有回答',
  video: '视频提问',
  phone: 'iPhone 和 iPad',
} as const
const U = USE_NAMES

export const PROMPTS: PromptDef[] = [
  // 讲解的写法、出图读 PDF 也带（2026-12-12 用户定：读 PDF 主要在学课程，最要分步讲解和出图；main/reading/prompts.ts 的 tutorSystem）；
  // 视频框一块问也带（main/video/index.ts 的 askSystem，图在问框里就地画）；iPhone 和 iPad「讲解一下」那一路也带这两段
  // （2026-12-14 iPad 补齐第二批 7 条起手机的回答也把 ```svg、```html 就地画成图；main/mobile-ai/prompt.ts 的 buildPrompt，云端那一路 Swift 读库里同一份设置.json）
  { id: 'explain', name: '讲解的写法', kind: 'edit', uses: [U.chat, U.pdf, U.video, U.phone], text: EXPLAIN_RULE },
  { id: 'fig', name: '出图', kind: 'edit', uses: [U.chat, U.pdf, U.video, U.phone], text: FIG_RULE },
  { id: 'cards', name: '出卡', kind: 'edit', uses: [U.cards], text: CARDS_RULE },
  { id: 'translate', name: '翻译', kind: 'edit', uses: [U.bilingual, U.selTranslate, U.subtitles], text: TRANSLATE_RULE },
  { id: 'dream', name: '梦游', kind: 'edit', uses: [U.dream], text: DREAM_RULE },
  ...pluginPrompts(courseNotes, 'course-notes', { spec: DEFAULT_SPEC }),
  { id: 'cite', name: '笔记链接的写法', kind: 'format', uses: [U.all], text: CITE_RULE },
  { id: 'math', name: '公式的写法', kind: 'format', uses: [U.all], text: MATH_RULE },
  { id: 'bold', name: '加粗的写法', kind: 'format', uses: [U.all], text: BOLD_RULE },
  { id: 'block', name: 'AI 块的写法', kind: 'format', uses: [U.chat], text: AI_BLOCK_RULE },
  { id: 'todo', name: '待办的写法', kind: 'format', uses: [U.chat], text: TODO_REMIND_RULE },
  { id: 'lang', name: '回答语言', kind: 'format', uses: [U.all], text: LANG_RULE },
  { id: 'mode', name: '全能模式', kind: 'format', uses: [U.chat, U.pdf, U.phone], text: MODES_RULE },
  // 只给软件读的结果：AI 只回结果给软件读，改了会读不出来，页上只列名字（「查看全部」）
  ...(
    [
      { id: 'dream-judge', name: '判断两篇笔记要不要加双链' },
      { id: 'wiki-judge', name: '把提到的东西链到词条' },
      { id: 'wiki-entry', name: '起草词条' },
      { id: 'mindmap', name: '认手写思维导图' },
      { id: 'when', name: '认待办里的日期' },
      { id: 'clip-summary', name: '剪藏摘要' },
      { id: 'clip-tags', name: '剪藏标签' },
      { id: 'feynman-extract', name: '费曼：拆知识点' },
      { id: 'feynman-same', name: '费曼：盖住答案卡' },
      { id: 'feynman-judge', name: '费曼：核对讲解' },
      { id: 'feynman-map', name: '费曼：补回导图' },
      { id: 'viz', name: '读 PDF：做可视化' },
      { id: 'find', name: 'Claude 查找' },
      { id: 'selbar-doc', name: '选中工具栏：处理选中的字' },
      { id: 'subagents', name: '后台子 Agent' },
    ] as const
  ).map(({ id, name }): PromptDef => ({ id, name, kind: 'internal', uses: [], text: '' })),
  // 功能自己的骨架：拼系统提示时用，页上不列
  ...(
    [
      ['agent', 'AI 对话：工具和规矩'],
      ['tutor', '读 PDF：讲解'],
      ['video-ask', '视频：框一块问'],
      ['phone', 'iPhone 和 iPad：经 Mac 转来'],
      ['mobile-chat', 'iPhone 和 iPad：AI 对话'],
      ['mobile-tutor', 'iPhone 和 iPad：讲解'],
      ['cmd', '/ 命令'],
    ] as const
  ).map(([id, name]): PromptDef => ({ id, name, kind: 'frame', uses: [], text: '' })),
]

export const promptDef = (id: string): PromptDef | undefined => PROMPTS.find((p) => p.id === id)

/**
 * 功能的骨架后面接登记表里的几段（讲解的写法、出图……）：每段前空一行，关了的（空串）不接。
 * AI 对话、读 PDF、视频框一块问、iPhone 和 iPad 讲解一下都用这一个（Swift 那份 MobileAIPrompt.withRules 照它）
 */
export const withRules = (system: string, ...rules: string[]) => system + rules.filter(Boolean).map((r) => `\n\n${r}`).join('')

/** 改过的那一份存在库里哪（相对库根） */
export const AI_DIR = '.canvas-notes/AI'
export const promptPath = (p: Pick<PromptDef, 'name'>) => `${AI_DIR}/提示词/${p.name}.md`

/** 一段字的指纹（记下「改的时候默认是哪一版」，默认更新了页上标「默认有更新」）：FNV-1a 32 位，十六进制 */
export function textHash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}
